"""Offline tests for routing and integrity. Set ISCAE_SAMPLE to an official timetable for extraction."""
import os
from pathlib import Path
import unittest
from unittest.mock import patch
import tempfile
import hashlib
import json
from monitor import LocalArchive, metadata, effective_day, compose_message, classify, clean, extract, EXCLUDE, OTHER

class MonitorTests(unittest.TestCase):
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
