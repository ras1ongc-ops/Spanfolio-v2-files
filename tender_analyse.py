"""Bounded, local tender extraction. Never executes document macros or follows links."""
import io, json, os, re, sys, zipfile, warnings
from pathlib import PurePosixPath
try:
    import resource
    resource.setrlimit(resource.RLIMIT_AS,(512*1024*1024,512*1024*1024))
    resource.setrlimit(resource.RLIMIT_CPU,(18,20))
except (ImportError, ValueError, OSError): pass
from pypdf import PdfReader
from openpyxl import load_workbook
warnings.simplefilter('ignore')
MAX_BYTES=8*1024*1024; MAX_EXPANDED=48*1024*1024; MAX_ENTRIES=1500
PATTERNS={
 'Tender ID':r'\b\d{4}_[A-Z][A-Z0-9]{1,20}_\d{3,}_\d+\b',
 'Name of work':r'\b(?:name of (?:the )?work|work name|tender title)\s*[:\-]?\s*(.{5,220})',
 'Estimated cost':r'\b(?:estimated (?:tender )?cost|estimated value|tender value|approximate cost|estimated amount)\s*(?:\([^)]{0,35}\))?\s*[:\-]?\s*((?:rs\.?|inr|₹)?\s*[\d][\d,. ]*(?:crores?|cr\.?|lakhs?|lacs?|lakh)?\b)',
 'Completion period':r'\b(?:period of completion|completion period|time (?:allowed )?for completion|period of work)\s*[:\-]?\s*(.{1,100})',
 'Earnest money':r'\b(?:earnest money(?: deposit)?|emd(?: amount)?)\s*(?:\([^)]{0,30}\))?\s*[:\-]?\s*((?:rs\.?|inr|₹)?\s*[\d][\d,. ]*(?:lakhs?|crores?)?\b|nil|exempted)',
 'Tender fee':r'\b(?:tender fee|cost of tender(?: documents?)?)\s*(?:\([^)]{0,30}\))?\s*[:\-]?\s*((?:rs\.?|inr|₹)?\s*[\d][\d,. ]*|nil)',
 'Bid submission deadline':r'\b(?:bid submission end date|last date (?:and time )?(?:for|of) (?:bid |tender )?submission|closing date(?: and time)?|bid submission deadline)\s*[:\-]?\s*(.{3,100})',
 'Bid opening date':r'\b(?:bid opening date|tender opening date|date of opening(?: of (?:bids|tender))?)\s*[:\-]?\s*(.{3,100})',
 'Contractor class':r'\b(?:class of contractor|contractor class|class of enlistment|eligible class)\s*[:\-]?\s*(.{1,120})',
 'Contract type':r'\b(?:type of contract|contract type|form of contract)\s*[:\-]?\s*(.{2,100})',
 'Location':r'\b(?:location of work|place of work|work location)\s*[:\-]?\s*(.{2,120})',
}
KEYWORDS={'Eligibility':r'eligib|enlistment|similar work|experience|turnover','Documents':r'certificate|affidavit|undertaking|registration|mandatory document','Contractual conditions':r'liquidated damages|defect liability|security deposit|performance security|escalation|price variation|arbitration|penalt','Corrigenda':r'corrigendum|amendment|addendum|revised date'}

def clean(s,n=250): return re.sub(r'\s+',' ',str(s or '')).strip()[:n]
def safe_zip(data, outer=False):
    z=zipfile.ZipFile(io.BytesIO(data)); infos=z.infolist()
    if len(infos)>MAX_ENTRIES or sum(x.file_size for x in infos)>MAX_EXPANDED: z.close(); raise ValueError('Archive exceeds safe expansion limits')
    for x in infos:
        p=PurePosixPath(x.filename.replace('\\','/'))
        if p.is_absolute() or '..' in p.parts or re.match(r'^[A-Za-z]:',str(p)) or x.flag_bits&1 or (x.external_attr>>16)&0o170000==0o120000: z.close(); raise ValueError('Unsafe or encrypted archive entry')
        if x.file_size>MAX_EXPANDED or (x.file_size>1024*1024 and x.file_size>max(x.compress_size,1)*200): z.close(); raise ValueError('Archive compression ratio exceeds limit')
    return z

def analyse(data,name):
    report={'files':[], 'fields':{}, 'clauses':[], 'boq':[], 'warnings':[]}
    def warn(s):
        if len(report['warnings'])<35: report['warnings'].append(clean(s,250))
    def scan(lines,source):
        for line in lines:
            line=clean(line,600)
            if not line: continue
            for field,pat in PATTERNS.items():
                m=re.search(pat,line,re.I)
                if not m: continue
                value=clean(m.group(1) if m.lastindex else m.group(0),220).strip(' :;-')
                if not value: continue
                if field not in report['fields']: report['fields'][field]=[]
                arr=report['fields'][field]
                if len(arr)<5 and not any(a['value'].casefold()==value.casefold() and a['source']==source for a in arr): arr.append({'value':value,'source':source,'excerpt':line[:280]})
            for label,pat in KEYWORDS.items():
                if len(report['clauses'])<30 and re.search(pat,line,re.I) and not any(x['excerpt']==line[:280] for x in report['clauses']): report['clauses'].append({'kind':label,'source':source,'excerpt':line[:280]})
    def parse_file(buf,label):
        ext=PurePosixPath(label).suffix.lower(); info={'name':label,'status':'Not analysed'};report['files'].append(info)
        try:
            if ext=='.pdf':
                if not buf.startswith(b'%PDF-'): raise ValueError('Invalid PDF signature')
                reader=PdfReader(io.BytesIO(buf),strict=False)
                if reader.is_encrypted: raise ValueError('Encrypted PDF is not supported')
                count=len(reader.pages); info['pages']=count; text_pages=0
                for i,p in enumerate(reader.pages[:80]):
                    txt=p.extract_text() or ''
                    if len(txt.strip())>15: text_pages+=1
                    scan(txt[:100000].splitlines(),f'{label} · page {i+1}')
                info['status']='Text extracted' if text_pages else 'No extractable text'
                if count>80: warn(label+': only first 80 pages analysed')
                if text_pages<min(count,80): warn(label+': some pages have little/no text; scans and drawings need manual review')
            elif ext=='.xlsx':
                with safe_zip(buf) as _z: pass
                wb=load_workbook(io.BytesIO(buf),read_only=True,data_only=True,keep_links=False)
                try:
                    for ws in wb.worksheets[:12]:
                        if ws.sheet_state!='visible': continue
                        headers=None
                        for idx,row in enumerate(ws.iter_rows(min_row=1,max_row=min(ws.max_row or 2000,2000),max_col=min(ws.max_column or 40,40),values_only=True),1):
                            values=[clean(v,300) if v is not None else '' for v in row]; source=f'{label} · {ws.title} row {idx}'
                            scan([' : '.join(v for v in values if v)],source)
                            if headers is None:
                                norm=[v.lower() for v in values]; desc=next((i for i,v in enumerate(norm) if re.search(r'description|item of work|particulars|item description',v)),None); qty=next((i for i,v in enumerate(norm) if re.search(r'\bqty\b|quantity|quantities',v)),None); unit=next((i for i,v in enumerate(norm) if re.search(r'\bunit\b|uom',v)),None)
                                if desc is not None and qty is not None and unit is not None: headers=(desc,qty,unit)
                                continue
                            d,q,u=(values[i] for i in headers)
                            if d and q and u and re.fullmatch(r'[-+]?\d[\d,.]*',q) and len(report['boq'])<60: report['boq'].append({'description':d,'quantity':q,'unit':u,'source':source})
                        if (ws.max_row or 0)>2000: warn(source.split(' row ')[0]+': only first 2,000 rows reviewed')
                    if len(wb.worksheets)>12: warn(label+': only first 12 worksheets reviewed')
                finally: wb.close()
                info['status']='Worksheet values extracted';warn(label+': cached values only; formulas not calculated, hidden sheets not reviewed')
            else: info['status']='Manual review required';warn(label+': unsupported format (convert legacy XLS to XLSX; drawings/scans require review)')
        except Exception as e: info['status']='Extraction failed';warn(label+': '+clean(type(e).__name__ if not isinstance(e,ValueError) else e,140))
    if PurePosixPath(name).suffix.lower()=='.zip':
        with safe_zip(data,True) as z:
            members=[i for i in z.infolist() if not i.is_dir() and not i.filename.startswith('__MACOSX/')]
            if len(members)>30: raise ValueError('Tender ZIP may contain at most 30 files')
            for member in members:
                label=clean(member.filename,160)
                if member.file_size>MAX_BYTES: report['files'].append({'name':label,'status':'Skipped: exceeds 8 MB'});warn(label+': file too large');continue
                if PurePosixPath(label).suffix.lower() not in ('.pdf','.xlsx'): report['files'].append({'name':label,'status':'Manual review required'});warn(label+': unsupported member; not opened');continue
                parse_file(z.read(member),label)
    else: parse_file(data,name)
    if len(report['boq'])>=60: warn('BOQ preview limited to 60 detected rows per upload; not a complete estimate')
    return report

if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(MAX_BYTES+1)
        if len(raw)>MAX_BYTES: raise ValueError('File exceeds 8 MB')
        print(json.dumps(analyse(raw,clean(sys.argv[1],150)),ensure_ascii=False))
    except Exception as e:
        print(json.dumps({'error':clean(e,180) if isinstance(e,ValueError) else 'Could not parse document'}))
