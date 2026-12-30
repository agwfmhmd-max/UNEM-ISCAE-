"""Offline tests for routing and integrity. Set ISCAE_SAMPLE to an official timetable for extraction."""
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import tempfile
import hashlib
import json
from monitor import candidates, process, PdfCache, LocalArchive, metadata, effective_day, compose_message, classify, clean, extract, EXCLUDE, OTHER

class MonitorTests(unittest.TestCase):
    @patch('monitor.time.sleep',return_value=None)
    def test_corrected_notice_same_pdf_and_replacement(self,_pause):
        # Labels only. No student, mark, Supabase request or email.
        original=b'document v1'
        replacement=b'document v2'
        title='Résultats Licence 2 FC S3 2026/2027'
        notice='https://www.iscae.mr/resultats/exemple'
        pdf='https://www.iscae.mr/storage/resultats/exemple.pdf'
        with tempfile.TemporaryDirectory() as folder, patch.dict(os.environ,{'UNEM_AUTO_PUBLISH':'1'}), \
              patch('monitor.api',side_effect=AssertionError('no external writes')):
            archive=LocalArchive(folder)
            self.addCleanup(archive.db.close)
            cache=PdfCache(folder)
            def run(heading,data,labels):
                with patch('monitor.candidates',return_value=[(notice,pdf,heading)]), \
                     patch('monitor.PdfCache.fetch',return_value=(data,'"strong"')), \
                     patch('monitor.extract',return_value=([labels],False)):
                    self.assertEqual(process('results',False,archive,cache),0)
                return json.loads((Path(folder)/'results.json').read_text())
            self.assertEqual(run('Résultats',original,title),[])
            ready=run(title,original,title)
            self.assertEqual(len(ready),1)
            self.assertEqual(ready[0]['semester'],'S3')
            self.assertEqual(ready[0]['track'],'FC')
            self.assertEqual(run(title,original,title),ready)
            self.assertEqual(archive.db.execute('select count(*) from files').fetchone()[0],1)
            self.assertEqual(run(title,replacement,title.replace('S3','S4')),[])
            corrected=run(title.replace('S3','S4'),replacement,title.replace('S3','S4'))
            self.assertEqual(len(corrected),1)
            self.assertEqual(corrected[0]['semester'],'S4')
            self.assertEqual(archive.db.execute('select count(*) from files').fetchone()[0],2)

    def test_page_discovery_and_independent_notices(self):
        from lxml import html
        pages={'/resultats':html.fromstring('<main><h1>Résultats</h1><a href="/resultats/first">Résultats</a>'
               '<a href="/resultats?page=2">2</a><a href="https://fixture.invalid/resultats?page=3">3</a></main>'),
               '/resultats?page=2':html.fromstring('<main><a href="/resultats/second">Résultats</a>'
               '<a href="/resultats?page=1">1</a></main>'),
               '/resultats/second':html.fromstring('<main><h1>Résultats L2 FC S3</h1>'
               '<a href="/storage/resultats/cours.pdf">FC</a></main>')}
        def page(path):
            if path=='/resultats/first': raise OSError('offline')
            return pages[path]
        with patch('monitor.listing',side_effect=page),patch('monitor.time.sleep'):
            documents=list(candidates('results'))
            self.assertEqual(len(documents),2)
            self.assertIsNone(documents[0][1])
            self.assertTrue(documents[1][1].endswith('/cours.pdf'))

    def test_retry_window_and_group_mismatch(self):
        with tempfile.TemporaryDirectory() as path:
            cache=PdfCache(path)
            with patch('monitor.time.time',return_value=1000):
                cache.note('file','"v1"','a'*64,'title')
                self.assertFalse(cache.due('file','title'))
                self.assertTrue(cache.due('file','changed'))
            with patch('monitor.time.time',return_value=87400):
                self.assertTrue(cache.due('file','title'))
        heading='Résultats L1 IG S1 2026/2027'
        self.assertEqual(classify('results',heading+' Groupe 1',[heading+' Groupe 2'],False)['state'],'review')

    def test_supervisor_notification_format(self):
        url='https://www.iscae.mr/storage/avis/tgara44r0AaBgeU2mjoIFYDIZGgpI1jitLXDBmkw.pdf'
        event={'kind':'schedules','event_type':'review','created_at':'2026-12-29T00:00:00Z',
               'iscae_publications':{'source_url':url}}
        def render():
            return compose_message(event,'test@fixture.invalid','https://fixture.invalid/')
        pending=render()
        self.assertIn('à vérifier',str(pending['Subject']))
        self.assertIn('https://fixture.invalid/#official-review',pending.get_content())
        self.assertIn(event['created_at'],pending.get_content())
        self.assertEqual(pending.get_content().count('à confirmer'),3)
        event['event_type']='published'
        self.assertIn(url,render().get_content())
        self.assertIn('publié',str(render()['Subject']))

    def test_reject_other_notices(self):
        self.assertTrue(EXCLUDE.search(clean('Résultats de la sélection pour l’admission aux Masters payants')))
        self.assertTrue(OTHER.search(clean('Planning des devoirs pour S1 et S3')))
        self.assertIsNone(classify('schedules','Emploi du temps',['convocation aux examens'],False))

    def test_programme_metadata(self):
        self.assertEqual(metadata('2026/2027 • Licence 2 Finance et comptabilité • S3'),
                         dict(academic_year='2026-2027',level='L2',track='FC',semester='S3'))
        self.assertEqual(metadata('Master 1 M-MPIAG semestre 1')['track'],'M-MPIAG')
        self.assertIsNone(metadata('L1 BA IG S1')['track'])
        self.assertIsNone(metadata('L2 S3 S4')['semester'])
        self.assertIsNone(metadata('2026/2028')['academic_year'])
        self.assertIsNone(effective_day('31 fevrier 2026'))

    def test_results_headings_only(self):
        # Parser-only labels. No PDF, student identity, grades, API call or persistence.
        heading='Résultats • Licence 2 • Finance et comptabilité • S3 • 2026/2027'
        with patch.dict(os.environ,{'UNEM_AUTO_PUBLISH':'1'}):
            self.assertEqual(classify('results',heading,[heading],False)['reason'],'verified')
            self.assertEqual(classify('results',heading,[heading],True)['state'],'review')
            self.assertEqual(classify('results',heading,[heading,heading.replace('S3','S4')],False)['state'],'review')
            self.assertIsNone(classify('results',heading+' - concours',[heading],False))
            self.assertIsNone(classify('results',heading,[],False))
        with patch.dict(os.environ,{'UNEM_AUTO_PUBLISH':'0'}):
            self.assertEqual(classify('results',heading,[heading],False)['state'],'review')

    def test_integrity(self):
        with self.assertRaises(ValueError):
            extract(b'%PDF-1.4\n')

    def test_mixed_and_ocr(self):
        headings=['Emploi du temps BA L1 S1 2026/2027','Emploi du temps FC L2 S3 2026/2027']
        self.assertEqual(classify('schedules',headings[0],headings,False)['state'],'review')
        self.assertEqual(classify('schedules',headings[0],headings[:1],True)['state'],'review')

    @unittest.skipUnless(os.getenv('ISCAE_SAMPLE'),'set ISCAE_SAMPLE to the November 2 official timetable PDF')
    def test_original(self):
        data=Path(os.environ['ISCAE_SAMPLE']).read_bytes()
        headers,ocr=extract(data)
        self.assertEqual(len(headers),36)
        title='Emplois du temps à partir du 02 novembre 2026'
        with patch.dict(os.environ,{'UNEM_AUTO_PUBLISH':'1'}):
            indexed=classify('schedules',title,headers,ocr)
            self.assertEqual(indexed['state'],'published')
            self.assertEqual(indexed['track'],'ALL')
            self.assertEqual(len(indexed['page_index']),36)
            self.assertEqual(indexed['page_index'][9],
                             dict(page=10,level='L1',semester='S1',track='IG',group_name='G3'))
            self.assertEqual(classify('schedules',title,headers,True)['state'],'review')
            self.assertEqual(classify('schedules',title,[*headers[:-1],headers[-1].replace('semestres impairs','')],False)['state'],'review')
            self.assertIsNone(classify('schedules','Convocation aux examens',headers,False))
            self.assertIsNone(classify('results',title,headers,False))
        with patch.dict(os.environ,{'UNEM_AUTO_PUBLISH':'0'}):
            self.assertEqual(classify('schedules',title,headers,ocr)['state'],'review')
        with tempfile.TemporaryDirectory() as path:
            archive=LocalArchive(path)
            doc=dict(indexed,digest=hashlib.sha256(data).hexdigest(),kind='schedules',
                     source_url='https://www.iscae.mr/storage/avis/tgara44r0AaBgeU2mjoIFYDIZGgpI1jitLXDBmkw.pdf')
            self.assertEqual(archive.put(doc,data),1)
            self.assertEqual(archive.put(doc,data),0)
            self.assertTrue(archive.known(doc['digest']))
            archive.finish('schedules','document integrity test')
            self.assertEqual(len(json.loads((Path(path)/'schedules.json').read_text())),1)
            archive.db.close()
        with self.assertRaises(ValueError): extract(data[:-64])

if __name__=='__main__':
    unittest.main()
