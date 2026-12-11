import io,zipfile,unittest
from tender_analyse import analyse
from openpyxl import Workbook
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject,NameObject,DecodedStreamObject

def pdf_fixture():
    w=PdfWriter();p=w.add_blank_page(width=612,height=792)
    font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
    p[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):w._add_object(font)})})
    lines=['Tender ID: 2026_MES_786661_1','Name of work: Example building','Estimated cost: Rs. 25000000','Completion period: 18 months','EMD: Rs. 325000','Tender fee: Rs. 2000','Bid submission end date: 25 Dec 2026','Contractor class: B','Mandatory certificate: registration','Liquidated damages: check clause 50']
    st=DecodedStreamObject();st.set_data(('BT /F1 12 Tf 40 740 Td '+ ' '.join(f'({x}) Tj 0 -20 Td' for x in lines)+' ET').encode());p[NameObject('/Contents')]=w._add_object(st);out=io.BytesIO();w.write(out);return out.getvalue()
def sheet_fixture():
    wb=Workbook();ws=wb.active;ws.title='BOQ';ws.append(['Item','Description','Qty','Unit']);ws.append([1,'Concrete',25,'m3']);ws.append([2,'Steel',125,'kg']);out=io.BytesIO();wb.save(out);return out.getvalue()
class Test(unittest.TestCase):
    def test_pdf(self):
        r=analyse(pdf_fixture(),'NIT.pdf');self.assertEqual(r['fields']['Tender ID'][0]['value'],'2026_MES_786661_1');self.assertIn('25000000',r['fields']['Estimated cost'][0]['value']);self.assertIn('page 1',r['fields']['Completion period'][0]['source']);self.assertTrue(r['clauses']);self.assertNotIn('Location',r['fields'])
    def test_excel(self):
        r=analyse(sheet_fixture(),'BOQ.xlsx');self.assertEqual(len(r['boq']),2);self.assertEqual(r['boq'][0]['quantity'],'25');self.assertIn('row 2',r['boq'][0]['source'])
    def test_zip(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w',zipfile.ZIP_DEFLATED) as z:z.writestr('NIT.pdf',pdf_fixture());z.writestr('BOQ.xlsx',sheet_fixture());z.writestr('Drawing.dwg',b'placeholder')
        r=analyse(b.getvalue(),'Tender.zip');self.assertEqual(len(r['files']),3);self.assertEqual(len(r['boq']),2);self.assertIn('Manual review',r['files'][2]['status'])
    def test_unsafe(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w') as z:z.writestr('../outside.pdf',b'fake')
        with self.assertRaises(ValueError):analyse(b.getvalue(),'bad.zip')
    def test_invalid(self):self.assertEqual(analyse(b'not pdf','bad.pdf')['files'][0]['status'],'Extraction failed')
    def test_scan(self):
        w=PdfWriter();w.add_blank_page(width=612,height=792);b=io.BytesIO();w.write(b);r=analyse(b.getvalue(),'scan.pdf');self.assertEqual(r['files'][0]['status'],'No extractable text');self.assertTrue(r['warnings'])
if __name__=='__main__':unittest.main(verbosity=2)
