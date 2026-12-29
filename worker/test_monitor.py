"""Offline tests for routing and integrity. Set ISCAE_SAMPLE to an official timetable for extraction."""
import os
from pathlib import Path
import unittest
from monitor import compose_message, classify, clean, extract, EXCLUDE, OTHER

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
        self.assertEqual(classify('schedules','Emplois du temps à partir du 02 novembre 2026',headers,ocr)['state'],'review')
        with self.assertRaises(ValueError): extract(data[:-64])

if __name__=='__main__':
    unittest.main()
