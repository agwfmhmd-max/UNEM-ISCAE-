"""ISCAE monitor. Default read-only. --local never contacts Supabase or SMTP."""
import argparse
import hashlib
import json
import os
import re
import smtplib
import sqlite3
import contextlib
import ssl
import subprocess
import tempfile
import time
import unicodedata
from datetime import datetime, timezone
from email.message import EmailMessage
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, urljoin, urlsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener

from lxml import html

SOURCE = 'https://www.iscae.mr'
LIMIT = 30 * 1024**2
EXCLUDE = re.compile(r'\b(selection|admission|concours|inscriptions?|convocations?|recrutement|communique|candidatures?)\b|مسابقة|استدعاء|انتقاء|إعلان إداري|القبول')
SCHEDULE = re.compile(r"\b(emplois? du temps|calendrier des cours|planning des cours|planning academique)\b|جدول الدروس")
OTHER = re.compile(r"\b(examens?|devoirs?|epreuves?|soutenances?|reclamations?|rattrapage)\b|امتحان|اختبار|مسابقة")
RESULT = re.compile(r'\b(resultats?|deliberations?|proces verbal|semestriel|releve de notes)\b|نتائج')
TRACK = r'(?<![\w-])(M-MPIAG|M-FC|IG-FP|FC-FP|TCM|GRH|SAE|DI|BA|RT|IG|FC)(?![\w-])'


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


client = build_opener(NoRedirect)


def read(url, method='GET', payload=None, headers=None, limit=LIMIT, response_info=None):
    for retry in range(3):
        try:
            req = Request(url, data=payload, headers={'User-Agent': 'UNEM-ISCAE-publications/1.0', **(headers or {})}, method=method)
            with client.open(req, timeout=22) as res:
                content = res.read(limit + 1)
                if len(content) > limit or (res.headers.get('Content-Length') and len(content) != int(res.headers['Content-Length'])):
                    raise ValueError('size_mismatch')
                if response_info is not None:
                    response_info['etag']=res.headers.get('ETag')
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


def result_notices(index):
    """Follow numbered pages in the current official results list only."""
    links = notice_links(index, 'results')
    visited = {1}
    pending = [index]
    while pending:
        page = pending.pop()
        for href in page.xpath('//main//a[@href]/@href'):
            parts = urlsplit(urljoin(SOURCE, href))
            if (parts.scheme, parts.netloc, parts.path) != ('https', 'www.iscae.mr', '/resultats'):
                continue
            query = parse_qs(parts.query)
            if set(query) != {'page'} or len(query['page']) != 1:
                continue
            value = query['page'][0]
            if not re.fullmatch(r'[1-9]\d{0,2}', value) or int(value) in visited:
                continue
            if len(visited) >= 50:
                raise ValueError('results_pagination_limit')
            visited.add(int(value))
            time.sleep(.65)
            other = listing('/resultats?page=' + value)
            links.update(notice_links(other, 'results'))
            pending.append(other)
    return links


def candidates(kind):
    section = 'resultats' if kind == 'results' else 'avis'
    index = listing('/' + section)
    links = result_notices(index) if kind == 'results' else notice_links(index,kind)
    if kind == 'schedules':
        # Only the current notices and the latest filtered page. Skip old archival years.
        links.update(notice_links(listing('/avis?type=emploi_du_temps'),kind))
    if not links and not re.search('aucun|0 publication',clean(label(index.xpath('//main')[0]))):
        raise ValueError('no_notices_found')
    for url, title in links.items():
        norm = clean(title)
        if EXCLUDE.search(norm) or (kind=='schedules' and (OTHER.search(norm) or not SCHEDULE.search(norm))):
            continue
        if kind == 'schedules':
            announced = re.search(r'\b(20\d{2})\b', norm)
            if announced and int(announced[1]) < datetime.now(timezone.utc).year - 1:
                continue
        time.sleep(.65)
        try:
            tree = listing(urlsplit(url).path)
        except (ValueError, OSError):
            # One inaccessible notice must not block the following programmes.
            yield url, None, None
            continue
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


# Use the institution's full programme names as well as the short codes.
PROGRAMMES = {
    'BA': r'banques? et assurances?',
    'FC': r'finance et comptabilite',
    'DI': r'developpement informatique',
    'IG': r'informatique de gestion',
    'GRH': r'gestion des ressources humaines',
    'RT': r'reseaux (?:informatiques )?et telecommunications',
    'SAE': r"statistiques? appliquees? a l['’]economie",
    'TCM': r'techniques commerciales et marketing',
}


def year_of(text):
    year = unique(re.findall(r'\b(20\d\d)\s*[/–-]\s*(20\d\d)\b', text))
    if year and int(year[1]) == int(year[0]) + 1:
        return '-'.join(year)


def metadata(text):
    text = clean(text)
    fields = text.upper()
    tracks = set(re.findall(TRACK, fields))
    if not re.search(r'\b(master|formation professionnelle|fp)\b', text, re.I):
        tracks.update(code for code, name in PROGRAMMES.items()
                      if re.search(r'\b' + name + r'\b', text, re.I))
    levels = set(re.findall(r'\b([LM][1-3])\b', fields))
    levels.update(('L' if cycle=='LICENCE' else 'M') + number
                  for cycle, number in re.findall(r'\b(LICENCE|MASTER)\s*([1-3])\b', fields))
    sem = unique(re.findall(r'\b(?:S|SEMESTRE\s*[:°-]?\s*)([1-6])\b', fields))
    return dict(academic_year=year_of(fields), track=unique(tracks), level=unique(levels),
                semester='S'+sem if sem else None)


def timetable_index(title, headers, date):
    """Only auto-file a bundle when every page has one complete, known profile."""
    if not effective_day(date) or not SCHEDULE.search(title) or OTHER.search(title) or EXCLUDE.search(title):
        return None
    year = unique(year_of(h) for h in headers)
    if not year or date[-4:] not in year.split('-'):
        return None
    if re.search(r'\b20\d\d\s*[/–-]\s*20\d\d\b', title) and year_of(title)!=year:
        return None
    index = []
    for page, text in enumerate(headers, 1):
        if (not SCHEDULE.search(text) or 'institut superieur de comptabilite' not in text
                or not all(x in text for x in ('lundi','mardi','mercredi','horaire'))
                or not re.search(r'\b\d{1,2}h\d{0,2}\s*[-–]\s*\d{1,2}h', text)):
            return None
        profiles = re.findall(r'\bprofil\s*:\s*([123])(?:ere|eme) annee (.{2,90}?)\s*:', text)
        parity = unique(re.findall(r'\bsemestres?\s+(impairs?|pairs?)\b', text))
        if len(profiles)!=1 or not parity:
            return None
        number, profile = profiles[0]
        matches = []
        for code,name in PROGRAMMES.items():
            match = re.fullmatch(name+r'(?: g([1-9]\d?))?(?: \(td\))?',profile.strip())
            if match:
                matches.append((code, match[1]))
        if len(matches)!=1:
            return None
        track, group = matches[0]
        semester = 2*int(number) - int(parity.startswith('im'))
        index.append(dict(page=page,track=track,level='L'+number,semester='S'+str(semester),
                          group_name='G'+group if group else None))
    keys = {(row['track'], row['level'], row['semester']) for row in index}
    if len(keys)>1:
        if any(metadata(title)[key] for key in ('level','track','semester')):
            return None
        track=level=semester='ALL'
    else:
        track,level,semester=keys.pop()
        if any(metadata(title)[k] not in (None,v)
               for k,v in (('level',level),('track',track),('semester',semester))):
            return None
    return dict(academic_year=year,level=level,track=track,semester=semester,
                group_name=unique(row['group_name'] for row in index),page_index=index)


def classify(kind,title,headers,scanned):
    title=clean(title)
    headers=[clean(h) for h in headers]
    if not headers or EXCLUDE.search(title):
        return None
    content=' '.join(headers)
    if EXCLUDE.search(content):
        return None
    if kind=='schedules':
        if not SCHEDULE.search(title) or not SCHEDULE.search(content) or OTHER.search(title+' '+content):
            return None
    elif kind=='results':
        if not RESULT.search(title) or not RESULT.search(content) or SCHEDULE.search(content):
            return None
    else:
        return None
    date=unique(re.findall(r'\b\d{1,2}\s+(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)\s+20\d{2}\b',title))
    fields=metadata(title+' '+content)
    evidence = RESULT if kind=='results' else SCHEDULE
    coherent=all(fields.values()) and all(evidence.search(h) and metadata(h)==fields for h in headers)
    if coherent:
        coherent=(int(fields['semester'][1])+1)//2==int(fields['level'][1]) and fields['track'].startswith('M-')==fields['level'].startswith('M')
    matched=coherent and all(metadata(title)[k]==fields[k] for k in ('track','semester','level'))
    fields.update(group_name=unique(re.findall(r'\bgroupe\s*[:.-]?\s*([a-z0-9]{1,3})\b',content)),page_index=[])
    if kind=='schedules' and any('profil' in h for h in headers):
        bundle=timetable_index(title,headers,date)
        matched=bool(bundle)
        if bundle:
            fields=bundle
    # A repeated token in a title is fine, conflicting groups cannot share a label.
    groups=set(re.findall(r'\b(?:groupe|g)\s*[:.-]?\s*([0-9]{1,2}|[a-z])\b',title+' '+content))
    if not fields['page_index'] and len(groups)>1:
        matched=False
    approved=matched and not scanned and os.getenv('UNEM_AUTO_PUBLISH','1')=='1'
    return dict(**fields,publication_date=date,pages=len(headers),
                state='published' if approved else 'review',
                reason='ocr' if scanned else 'ambiguous' if not matched else 'verified')


class LocalArchive:
    """Standalone local receipt test. Only public links and classifications enter the feed."""
    def __init__(self, folder):
        self.path = Path(folder).resolve()
        self.path.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.db = sqlite3.connect(self.path/'monitor.sqlite')
        self.db.executescript("""
            create table if not exists files(digest text primary key, kind text, record text, original blob);
            create table if not exists runs(checked_at text, kind text, details text);
        """)

    def known(self, digest):
        return self.db.execute('select 1 from files where digest=?',(digest,)).fetchone() is not None

    def pending(self, digest, kind, url):
        row = self.db.execute('select record from files where digest=? and kind=?',(digest,kind)).fetchone()
        if not row: return False
        previous = json.loads(row[0])
        return (previous.get('state')=='review' and not previous.get('reviewed_at')
                and previous.get('source_url')==url)

    def put(self, record, original):
        with self.db:
            row = self.db.execute('insert or ignore into files values(?,?,?,?)',
                 (record['digest'],record['kind'],json.dumps(record),original))
            if (row.rowcount==0 and record['state']=='published'
                    and self.pending(record['digest'],record['kind'],record['source_url'])):
                previous = self.db.execute('select record from files where digest=?',(record['digest'],)).fetchone()[0]
                updated = dict(record, detected_at=json.loads(previous).get('detected_at',record.get('detected_at')))
                row = self.db.execute('update files set record=? where digest=? and record=?',
                                      (json.dumps(updated),record['digest'],previous))
            stored = self.db.execute('select original from files where digest=?',(record['digest'],)).fetchone()[0]
            if hashlib.sha256(stored).hexdigest()!=record['digest']:
                raise ValueError('local_copy_mismatch')
        return row.rowcount

    def finish(self, kind, details):
        with self.db:
            self.db.execute('insert into runs values(?,?,?)',(datetime.now(timezone.utc).isoformat(),kind,details))
        feed=[]
        seen=set()
        for (value,) in self.db.execute('select record from files where kind=? order by rowid desc',(kind,)):
            row=json.loads(value)
            if row['source_url'] in seen: continue
            seen.add(row['source_url'])
            if row['state']=='published':
                feed.append({k:row.get(k) for k in ('kind','source_url','track','level','semester',
                         'group_name','academic_year','publication_date','effective_date','page_index','detected_at')})
        feed.sort(key=lambda doc:effective_day(doc['publication_date']) or doc['detected_at'][:10],reverse=True)
        dest=self.path/(kind+'.json')
        with tempfile.NamedTemporaryFile('w',dir=self.path,delete=False) as output:
            json.dump(feed,output,ensure_ascii=False)
        os.replace(output.name,dest)


def effective_day(date):
    if not date:
        return None
    months='janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre'.split()
    try:
        day,month,year=date.split()
        return datetime(int(year),months.index(month)+1,int(day)).date().isoformat()
    except ValueError:
        return None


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


class PdfCache:
    """Store validators only after the original is durable. Never cache the body twice."""
    def __init__(self, folder):
        folder=Path(folder)
        folder.mkdir(mode=0o700,parents=True,exist_ok=True)
        self.path=folder/'public-validators.json'
        try:
            self.entries=json.loads(self.path.read_text())
            if not isinstance(self.entries,dict): self.entries={}
        except (OSError,ValueError):
            self.entries={}

    def due(self, url, evidence):
        last = self.entries.get(url) or {}
        checked = last.get('checked',0)
        return (last.get('evidence')!=evidence or not isinstance(checked,(int,float))
                or not 0 <= time.time()-checked < 86400)

    def fetch(self, url, known, refresh=False):
        last=self.entries.get(url) or {}
        etag=last.get('etag')
        # A strong validator and a previously archived digest are both required.
        headers={}
        if not refresh and etag and re.fullmatch(r'"[!-~]{1,190}"',etag) and known(last.get('digest','')):
            headers['If-None-Match']=etag
        info={}
        try:
            data=read(url,headers=headers,response_info=info)
        except HTTPError as exc:
            if exc.code==304 and headers:
                return None,etag
            raise
        return data,info.get('etag')

    def note(self,url,etag,digest,evidence=None):
        if not etag or not re.fullmatch(r'"[!-~]{1,190}"',etag):
            return
        prior=self.entries.get(url) or {}
        checked = time.time() if evidence else prior.get('checked',0)
        self.entries[url]=dict(etag=etag,digest=digest,evidence=evidence or prior.get('evidence'),checked=checked)
        # Failure to persist a bandwidth optimisation must not turn a completed upload into a failure.
        with contextlib.suppress(OSError):
            with tempfile.NamedTemporaryFile('w',dir=self.path.parent,delete=False) as f:
                json.dump(dict(list(self.entries.items())[-512:]),f)
            os.replace(f.name,self.path)


def process(kind,commit,local=None,cache=None):
    if commit and local is not None:
        raise ValueError("conflicting_modes")
    def known(digest):
        if not re.fullmatch('[0-9a-f]{64}',digest):
            return False
        if local: return local.known(digest)
        if commit: return bool(api('/rest/v1/iscae_publications?select=digest&digest=eq.'+digest))
        return False

    def pending(digest,pdf):
        if local: return local.pending(digest,kind,pdf)
        if commit:
            rows=api('/rest/v1/iscae_publications?select=source_url&digest=eq.'+digest+
                     '&state=eq.review&reviewed_at=is.null&kind=eq.'+kind)
            return bool(rows and rows[0]['source_url']==pdf)
        return False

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
                evidence=hashlib.sha256(('v2|'+kind+'|'+title+'|'+os.getenv('UNEM_AUTO_PUBLISH','1')).encode()).hexdigest()
                refresh=not cache or cache.due(pdf,evidence)
                data,etag=cache.fetch(pdf,known,refresh) if cache else (read(pdf),None)
                if data is None: continue
                digest=hashlib.sha256(data).hexdigest()
                exists=known(digest)
                if exists and not (refresh and pending(digest,pdf)):
                    if cache: cache.note(pdf,etag,digest,evidence if refresh else None)
                    continue
                headers,ocr=extract(data)
                fields=classify(kind,title,headers,ocr)
                if not fields:
                    continue
                fields['effective_date']=effective_day(fields['publication_date'])
                if not commit:
                    if local:
                        added += local.put(dict(fields,digest=digest,kind=kind,source_url=pdf,notice_url=url,
                                  detected_at=datetime.now(timezone.utc).isoformat()),data)
                        if cache: cache.note(pdf,etag,digest,evidence)
                    print(kind,fields['pages'],fields['reason'],fields['state'],digest[:12])
                    continue
                path='/storage/v1/object/iscae-originals/'+digest+'.pdf'
                if exists:
                    # Only a previously unclassified, untouched record may advance.
                    if fields['state']=='published':
                        if hashlib.sha256(api(path)).hexdigest()!=digest: raise ValueError('copy_mismatch')
                        changed=api('/rest/v1/iscae_publications?digest=eq.'+digest+
                                    '&state=eq.review&reviewed_at=is.null&kind=eq.'+kind,
                                    'PATCH',fields,'return=representation')
                        added+=len(changed or [])
                    if cache: cache.note(pdf,etag,digest,evidence)
                    continue
                try:
                    api(path,'POST',data)
                except HTTPError as err:
                    if err.code not in (400,409): raise
                if hashlib.sha256(api(path)).hexdigest()!=digest: raise ValueError('copy_mismatch')
                api('/rest/v1/iscae_publications?on_conflict=digest','POST',
                    dict(fields,digest=digest,source_url=pdf,notice_url=url,kind=kind),'resolution=ignore-duplicates,return=minimal')
                if cache: cache.note(pdf,etag,digest,evidence)
                added+=1
            except Exception as ex:
                errors+=1
                print(kind,'file',type(ex).__name__)
    except Exception as ex:
        errors+=1
        print(kind,'source',type(ex).__name__)
    details=f'files={total} added={added} errors={errors}'
    print(kind,details)
    if local:
        local.finish(kind,details)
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
    modes=parser.add_mutually_exclusive_group()
    modes.add_argument('--commit',action='store_true')
    modes.add_argument('--local',type=Path,help='Private local archive and JSON feeds. No Supabase or email.')
    parser.add_argument('--only',choices=['results','schedules'])
    args=parser.parse_args()
    local=LocalArchive(args.local) if args.local else None
    folder=args.local or (os.getenv('STATE_DIRECTORY') if args.commit else None)
    cache=PdfCache(folder) if folder else None
    failures=0
    for category in ([args.only] if args.only else ['results','schedules']):
        try:
            failures+=process(category,args.commit,local,cache)
        except Exception as error:
            print(category,'unavailable',type(error).__name__)
            failures+=1
    if local: local.db.close()
    if args.commit:
        try: failures+=mail()
        except Exception as error:
            print('mail',type(error).__name__)
            failures+=1
    raise SystemExit(int(failures>0))
