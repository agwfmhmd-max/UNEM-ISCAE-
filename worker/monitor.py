"""ISCAE monitor. Read-only unless --commit is explicitly supplied. No marks are extracted."""
import argparse
import hashlib
import json
import os
import re
import smtplib
import ssl
import subprocess
import tempfile
import time
import unicodedata
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

from lxml import html

SOURCE = 'https://www.iscae.mr'
LIMIT = 30 * 1024**2
EXCLUDE = re.compile(r'\b(selection|admission|concours|inscriptions?|convocations?|recrutement|communique|candidatures?)\b')
SCHEDULE = re.compile(r"\b(emplois? du temps|calendrier des cours|planning des cours|planning academique)\b|جدول الدروس")
OTHER = re.compile(r"\b(examens?|devoirs?|epreuves?|soutenances?|reclamations?|rattrapage)\b")
RESULT = re.compile(r'\b(resultats?|deliberations?|proces verbal|semestriel|releve de notes)\b|نتائج')
TRACK = r'(?<![\w-])(M-MPIAG|M-FC|IG-FP|FC-FP|TCM|GRH|SAE|DI|BA|RT|IG|FC)(?![\w-])'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


client = build_opener(NoRedirect)


def read(url, method='GET', payload=None, headers=None, limit=LIMIT):
    for retry in range(3):
        try:
            req = Request(url, data=payload, headers={'User-Agent': 'UNEM-ISCAE-publications/1.0', **(headers or {})}, method=method)
            with client.open(req, timeout=22) as res:
                content = res.read(limit + 1)
                if len(content) > limit or (res.headers.get('Content-Length') and len(content) != int(res.headers['Content-Length'])):
                    raise ValueError('size_mismatch')
                return content
        except OSError as exc:
            if isinstance(exc, HTTPError) and exc.code not in (408,429,500,502,503,504):
                raise
            if retry == 2:
                raise
            time.sleep(2 ** (retry + 1))


def clean(s):
    return ' '.join(''.join(c for c in unicodedata.normalize('NFKD', s) if not unicodedata.combining(c)).lower().split())


def listing(path):
    page = html.fromstring(read(SOURCE + path, limit=3_000_000), parser=html.HTMLParser(encoding='utf-8'))
    if not page.xpath('//main') or not page.xpath('//main//h1'):
        raise ValueError('unexpected_layout')
    return page


def label(el):
    return ' '.join(' '.join(el.itertext()).split())


def notice_links(tree, kind):
    section = 'resultats' if kind == 'results' else 'avis'
    links = {}
    for a in tree.xpath('//main//a[@href]'):
        url = urljoin(SOURCE, a.get('href'))
        if not re.fullmatch(SOURCE.replace('.',r'\.') + '/' + section + '/[a-zA-Z0-9_-]+',url):
            continue
        title = label(a)
        if len(title) > len(links.get(url,'')):
            links[url] = title
    return links


def candidates(kind):
    section = 'resultats' if kind == 'results' else 'avis'
    index = listing('/' + section)
    links = notice_links(index,kind)
    if kind == 'schedules':
        links.update(notice_links(listing('/avis?type=emploi_du_temps'),kind))
    if not links and not re.search('aucun|0 publication',clean(label(index.xpath('//main')[0]))):
        raise ValueError('no_notices_found')
    checked = 0
    for url, title in links.items():
        norm = clean(title)
        if EXCLUDE.search(norm) or (kind=='schedules' and (OTHER.search(norm) or not SCHEDULE.search(norm))):
            continue
        if checked >= (12 if kind=='results' else 4):
            break
        checked += 1
        time.sleep(.65)
        tree = listing(urlsplit(url).path)
        heading = label(tree.xpath('//main//h1')[0])
        text = clean(heading)
        if EXCLUDE.search(text) or (kind=='schedules' and (not SCHEDULE.search(text) or OTHER.search(text))):
            continue
        if kind=='results' and not RESULT.search(text):
            continue
        found = set()
        for a in tree.xpath('//main//a[@href]'):
            pdf = quote(urljoin(SOURCE, a.get('href')),safe=':/%')
            if not re.fullmatch(r'https://www\.iscae\.mr/(?:storage/'+section+r'|sites/default/files)/[a-zA-Z0-9_%./-]+\.pdf',pdf) or '..' in pdf or pdf in found:
                continue
            found.add(pdf)
            title_text=clean(heading+' '+label(a))
            if EXCLUDE.search(title_text) or (kind=='schedules' and OTHER.search(title_text)):
                continue
            yield url,pdf,title_text
        if not found:
            print(kind,'unsupported attachment')
            yield url,None,None


def execute(*args, timeout=55):
    r = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=True)
    if b'Syntax Error' in r.stderr or b'Damaged' in r.stderr:
        raise ValueError('damaged_pdf')
    return r.stdout.decode('utf-8',errors='replace')


def extract(data):
    if not (data.startswith(b'%PDF-') and data.rstrip().endswith(b'%%EOF')) or len(data)>LIMIT:
        raise ValueError('malformed_pdf')
    with tempfile.TemporaryDirectory() as folder:
        f=Path(folder)/'document.pdf'
        f.write_bytes(data)
        info=execute('pdfinfo',str(f))
        count=int(re.search(r'(?m)^Pages:\s+(\d+)',info).group(1))
        if not 1<=count<=250 or re.search(r'Encrypted:\s+yes',info):
            raise ValueError('unsupported_pdf')
        pages=execute('pdftotext','-layout',str(f),'-').split('\f')
        if len(pages)<count:
            raise ValueError('missing_page')
        scanned=False
        headers=[]
        for n,page in enumerate(pages[:count],1):
            if len(clean(page)) < 55:
                scanned=True
                prefix=Path(folder)/'scan'
                execute('pdftoppm','-png','-singlefile','-scale-to','1700','-f',str(n),'-l',str(n),str(f),str(prefix))
                page=execute('tesseract',str(prefix)+'.png','stdout','-l',os.getenv('OCR_LANG','fra+ara+eng'))
                if len(clean(page))<25:
                    raise ValueError('unreadable_page')
            # Keep only transient headings. Never log or persist extracted student data.
            headers.append(clean(' '.join(page.splitlines()[:12])))
        return headers,scanned


def unique(items):
    values=set(items)
    return values.pop() if len(values)==1 else None


def classify(kind,title,headers,scanned):
    title=clean(title)
    headers=[clean(h) for h in headers]
    content=' '.join(headers)
    if kind=='schedules' and (not SCHEDULE.search(content) or OTHER.search(content) or EXCLUDE.search(content)):
        return None
    if kind=='results' and (not RESULT.search(content) or EXCLUDE.search(content)):
        return None
    def meta(t):
        text=clean(t).upper()
        year=unique(re.findall(r'\b(20\d\d)\s*[/–-]\s*(20\d\d)\b',text))
        track=unique(re.findall(TRACK,text))
        level=unique(re.findall(r'\b([LM][1-3])\b',text))
        sem=unique(re.findall(r'\b(?:S|SEMESTRE\s*[:°-]?\s*)([1-6])\b',text))
        return {'academic_year':'-'.join(year) if year and int(year[1])==int(year[0])+1 else None,
                'track':track,'level':level,'semester':'S'+sem if sem else None}
    fields=meta(title+' '+content)
    coherent=all(fields.values()) and all(meta(h)==fields for h in headers)
    if coherent:
        coherent=(int(fields['semester'][1])+1)//2==int(fields['level'][1]) and fields['track'].startswith('M-')==fields['level'].startswith('M')
    # Automatic publication requires independent agreement with the source label.
    matched=coherent and all(meta(title)[k]==fields[k] for k in ('track','semester','level'))
    approved=matched and not scanned and os.getenv('UNEM_AUTO_PUBLISH')=='1'
    group=unique(re.findall(r'\bgroupe\s*[:.-]?\s*([a-z0-9]{1,3})\b',content))
    date=unique(re.findall(r'\b\d{1,2}\s+[a-z]+\s+20\d{2}\b',title))
    return dict(**fields,group_name=group,publication_date=date,pages=len(headers),
                state='published' if approved else 'review',
                reason='ocr' if scanned else 'ambiguous' if not matched else 'verified')


def api(path, method='GET', obj=None, prefer='return=minimal'):
    token=os.environ['SUPABASE_SERVICE_ROLE_KEY']
    base=os.environ['SUPABASE_URL'].rstrip('/')
    if not re.fullmatch(r'https://[a-z0-9]+\.supabase\.co',base):
        raise ValueError('invalid_project')
    binary=isinstance(obj,bytes)
    headers={'apikey':token,'Authorization':'Bearer '+token,'Prefer':prefer,
             'Content-Type':'application/pdf' if binary else 'application/json'}
    data=read(base+path,method,obj if binary else None if obj is None else json.dumps(obj).encode(),headers)
    if path.startswith('/storage/'): return data
    return json.loads(data) if data else None


def process(kind,commit):
    total=added=errors=0
    queued=[]
    if commit:
        queued=api('/rest/v1/iscae_runs?select=id&outcome=eq.queued&kind=eq.'+kind)
    try:
        for url,pdf,title in candidates(kind):
            if pdf is None:
                errors+=1
                continue
            total+=1
            try:
                time.sleep(.8)
                data=read(pdf)
                digest=hashlib.sha256(data).hexdigest()
                if commit and api('/rest/v1/iscae_publications?select=digest&digest=eq.'+digest):
                    continue
                headers,ocr=extract(data)
                fields=classify(kind,title,headers,ocr)
                if not fields:
                    continue
                if not commit:
                    print(kind,fields['pages'],fields['reason'],fields['state'],digest[:12])
                    continue
                path='/storage/v1/object/iscae-originals/'+digest+'.pdf'
                try:
                    api(path,'POST',data)
                except HTTPError as err:
                    if err.code not in (400,409): raise
                if hashlib.sha256(api(path)).hexdigest()!=digest: raise ValueError('copy_mismatch')
                api('/rest/v1/iscae_publications?on_conflict=digest','POST',
                    dict(fields,digest=digest,source_url=pdf,notice_url=url,kind=kind),'resolution=ignore-duplicates,return=minimal')
                added+=1
            except Exception as ex:
                errors+=1
                print(kind,'file',type(ex).__name__)
    except Exception as ex:
        errors+=1
        print(kind,'source',type(ex).__name__)
    details=f'files={total} added={added} errors={errors}'
    print(kind,details)
    if commit:
        api('/rest/v1/iscae_runs','POST',dict(kind=kind,outcome='error' if errors else 'ok',details=details))
        for task in queued:
            api('/rest/v1/iscae_runs?id=eq.'+str(task['id']),'PATCH',{'outcome':'done' if not errors else 'error'})
    return errors


def compose_message(event, sender, site):
    doc=event.get('iscae_publications') or {}
    msg=EmailMessage()
    msg['From']=sender
    msg['To']='agwfmhmd@gmail.com'
    name='Résultats' if event['kind']=='results' else 'Emploi du temps'
    state={'failure':'échec du contrôle','published':'publié','rejected':'écarté','review':'à vérifier'}[event['event_type']]
    msg['Subject']=f'UNEM ISCAE • {name} • {state}'
    link=doc.get('source_url') if event['event_type']=='published' else site.rstrip('/')+'/#official-review'
    labels=' · '.join(doc.get(k) or 'à confirmer' for k in ('level','track','semester'))
    msg.set_content(f"{name} · {state}\n{labels}\n{doc.get('detected_at') or event['created_at']}\n{link}")
    return msg


def mail():
    failed=0
    queue=api('/rest/v1/iscae_outbox?select=*,iscae_publications(level,track,semester,source_url,detected_at)&sent_at=is.null&attempts=lt.8&order=created_at&limit=30')
    for event in queue:
        msg = compose_message(event, os.environ['SMTP_FROM'], os.environ['SITE_URL'])
        update={'attempts':event['attempts']+1}
        try:
            with smtplib.SMTP_SSL(os.environ['SMTP_HOST'],465,timeout=20,context=ssl.create_default_context()) as smtp:
                smtp.login(os.environ['SMTP_USER'],os.environ['SMTP_PASSWORD'])
                smtp.send_message(msg)
            update['sent_at']=datetime.now(timezone.utc).isoformat()
        except (OSError,smtplib.SMTPException):
            failed+=1
        api('/rest/v1/iscae_outbox?event_id=eq.'+quote(event['event_id'],safe=''),'PATCH',update)
    return failed


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--commit',action='store_true')
    parser.add_argument('--only',choices=['results','schedules'])
    args=parser.parse_args()
    failures=0
    for category in ([args.only] if args.only else ['results','schedules']):
        try:
            failures+=process(category,args.commit)
        except Exception as error:
            print(category,'unavailable',type(error).__name__)
            failures+=1
    if args.commit:
        try: failures+=mail()
        except Exception as error:
            print('mail',type(error).__name__)
            failures+=1
    raise SystemExit(int(failures>0))
