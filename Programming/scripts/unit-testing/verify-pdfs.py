"""Inspect all produced PDF pages and render review contact sheets. Needs PyMuPDF."""
from pathlib import Path
import fitz, json, re

FILES=[Path('UnitTesting/TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.pdf')]
out=Path('Programming/test-results/unit-testing/pdf-qa');out.mkdir(parents=True,exist_ok=True)
report=[]
for index,file in enumerate(FILES):
    doc=fitz.open(file);pages=[]
    for number,page in enumerate(doc):
        text=page.get_text();spans=[s for b in page.get_text('dict')['blocks'] if 'lines' in b for l in b['lines'] for s in l['spans']]
        outside=[s['text'][:100] for s in spans if (r:=fitz.Rect(s['bbox'])).x0 < -1 or r.x1>page.rect.width+1 or r.y0< -1 or r.y1>page.rect.height+1]
        pix=page.get_pixmap(matrix=fitz.Matrix(.6,.6),alpha=False);pix.save(out/f'{index}-{number+1:03}.png')
        pages.append({'page':number+1,'characters':len(text),'outsidePageText':outside,'minimumFontSize':min((s['size'] for s in spans),default=0),'width':page.rect.width,'height':page.rect.height})
    for start in range(0,len(doc),12):
        contact=fitz.open();sheet=contact.new_page(width=1200,height=1300)
        for offset in range(min(12,len(doc)-start)):
            col=offset%4;row=offset//4;thumb=out/f'{index}-{start+offset+1:03}.png'
            sheet.insert_text((col*300+10,row*425+17),f'{file.stem} / p{start+offset+1}',fontsize=9)
            sheet.insert_image(fitz.Rect(col*300+5,row*425+25,(col+1)*300-5,(row+1)*425-5),filename=str(thumb),keep_proportion=True)
        sheet.get_pixmap().save(out/f'contact-{index}-{start//12+1}.png');contact.close()
    report.append({'file':str(file).replace('\\','/'),'pages':pages,'pageCount':len(doc),'blankPages':[p['page'] for p in pages if p['characters']<45]})
    if index==0:
        combined='\n'.join(p.get_text() for p in doc)
        cases=json.loads(Path('Programming/tests/evidence/test-cases.json').read_text(encoding='utf8'))
        missing=[c['id'] for c in cases if c['id'] not in combined]
        report[-1]['missingCaseIds']=missing
        if missing:raise RuntimeError('PDF lost case IDs '+str(missing))
    doc.close()
Path('Programming/tests/evidence/pdf-validation.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print([(r['file'],r['pageCount'],r['blankPages'],sum(bool(p['outsidePageText']) for p in r['pages'])) for r in report])
