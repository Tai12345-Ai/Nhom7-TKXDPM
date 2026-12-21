"""Render the repository's Design Pattern report. Requires reportlab and pypdfium2 for QA."""
from pathlib import Path
import hashlib
import html
import json
import re
import textwrap
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Preformatted, KeepTogether
from reportlab.graphics.shapes import Drawing, Rect, String, Line, Polygon

ROOT = Path(__file__).resolve().parents[3]
DEST = ROOT / 'GoodDesign' / 'DesignPattern'
font_candidates = [Path('C:/Windows/Fonts'), Path('/usr/share/fonts/truetype/dejavu')]
for folder in font_candidates:
    names = ['times.ttf','timesbd.ttf','timesi.ttf','consola.ttf'] if 'Windows' in str(folder) else ['DejaVuSerif.ttf','DejaVuSerif-Bold.ttf','DejaVuSerif-Italic.ttf','DejaVuSansMono.ttf']
    if all((folder / n).exists() for n in names):
        for label, name in zip(['Report','ReportBold','ReportItalic','Code'],names):
            pdfmetrics.registerFont(TTFont(label,str(folder/name)))
        break
else:
    raise RuntimeError('Install a Unicode TrueType font family (Times New Roman or DejaVu).')
pdfmetrics.registerFontFamily('Report',normal='Report',bold='ReportBold',italic='ReportItalic',boldItalic='ReportBold')
styles=getSampleStyleSheet()
for name in ['Normal','BodyText']:
    styles[name].fontName='Report'; styles[name].fontSize=12; styles[name].leading=15; styles[name].spaceAfter=7
styles.add(ParagraphStyle('ReportTitle',fontName='ReportBold',fontSize=18,leading=22,spaceAfter=13))
styles.add(ParagraphStyle('Section',fontName='ReportBold',fontSize=15,leading=18,spaceBefore=14,spaceAfter=9,keepWithNext=True))
styles.add(ParagraphStyle('Subsection',fontName='ReportBold',fontSize=12.5,leading=16,spaceBefore=10,spaceAfter=7,keepWithNext=True))
styles.add(ParagraphStyle('Cell',fontName='Report',fontSize=9.5,leading=12,spaceAfter=0))
styles.add(ParagraphStyle('Caption',fontName='ReportItalic',fontSize=9.5,leading=12,spaceAfter=8))
styles.add(ParagraphStyle('Snippet',fontName='Code',fontSize=7.7,leading=10,backColor=colors.HexColor('#F3F3F3'),borderPadding=7,spaceBefore=4,spaceAfter=10))

def inline(value):
    value=html.escape(value)
    value=re.sub(r'`([^`]+)`',r'<font name="Code" size="9">\1</font>',value)
    value=re.sub(r'\*\*([^*]+)\*\*',r'<b>\1</b>',value)
    return value

def arrow(d,x1,y1,x2,y2):
    d.add(Line(x1,y1,x2,y2,strokeColor=colors.HexColor('#555555'),strokeWidth=.7))
    if y1==y2:
        sign=1 if x2>x1 else -1
        d.add(Polygon([x2,y2,x2-5*sign,y2+2.2,x2-5*sign,y2-2.2],fillColor=colors.HexColor('#555555'),strokeColor=None))
    else:
        sign=1 if y2>y1 else -1
        d.add(Polygon([x2,y2,x2-2.2,y2-5*sign,x2+2.2,y2-5*sign],fillColor=colors.HexColor('#555555'),strokeColor=None))

def box(d,x,y,w,label,sub=''):
    d.add(Rect(x,y,w,35,strokeColor=colors.HexColor('#999999'),fillColor=colors.HexColor('#F8F8F8'),strokeWidth=.6))
    d.add(String(x+w/2,y+20,label,fontName='ReportBold',fontSize=8.6,textAnchor='middle'))
    if sub:d.add(String(x+w/2,y+8,sub,fontName='Report',fontSize=8,textAnchor='middle'))

def factory_diagram():
    d=Drawing(468,130)
    box(d,0,90,145,'ProductManagementController','Client')
    box(d,164,90,140,'MediaProductCreator','Creator: createHandler()')
    box(d,323,90,145,'MediaTypeHandler','Product interface')
    arrow(d,145,107,164,107);arrow(d,304,107,323,107)
    for x,creator,handler in [(0,'BookCreator','BookHandler'),(120,'CDCreator','CDHandler'),(240,'DVDCreator','DVDHandler'),(360,'NewspaperCreator','NewspaperHandler')]:
        box(d,x,18,108,creator,handler)
    d.add(String(234,70,'Bốn lớp con override createHandler(); mỗi lớp tạo một Handler.',fontName='Report',fontSize=9,textAnchor='middle'))
    return d

def adapter_diagram():
    d=Drawing(468,195)
    box(d,158,155,152,'PayOrderController','Client')
    box(d,0,105,216,'IPaymentCard','Target')
    box(d,252,105,216,'IPaymentQRCode','Target')
    arrow(d,200,155,108,140);arrow(d,268,155,360,140)
    box(d,0,55,216,'PayPalPaymentService','Adapter implements Target')
    box(d,252,55,216,'VietQRPaymentService','Adapter implements Target')
    arrow(d,108,90,108,105);arrow(d,360,90,360,105)
    box(d,0,0,216,'OrdersClient / PaymentsClient','Adaptees; mapping: PayPalMapper')
    box(d,252,0,216,'VietQRApiClient','Adaptee; mapping: VietQRPaymentMapper')
    arrow(d,108,55,108,35);arrow(d,360,55,360,35)
    return d

lines=(DEST/'Report.md').read_text(encoding='utf-8').splitlines()
story=[];i=0
while i<len(lines):
    line=lines[i]
    if not line.strip():i+=1;continue
    if line.startswith('```'):
        code=[];i+=1
        while i<len(lines) and not lines[i].startswith('```'):
            code.extend(textwrap.wrap(lines[i],width=96,replace_whitespace=False,drop_whitespace=False) or ['']);i+=1
        story.append(KeepTogether([Preformatted('\n'.join(code),styles['Snippet'])]));i+=1;continue
    if line.startswith('|'):
        data=[]
        while i<len(lines) and lines[i].startswith('|'):
            cells=[s.strip() for s in lines[i].strip().strip('|').split('|')]
            if not all(re.fullmatch(r':?-+:?',s or ' ') for s in cells):data.append([Paragraph(inline(c),styles['Cell']) for c in cells])
            i+=1
        cols=len(data[0]);widths=[468/cols]*cols
        table=Table(data,colWidths=widths,repeatRows=1,hAlign='LEFT')
        table.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#E8E8E8')),('GRID',(0,0),(-1,-1),.4,colors.HexColor('#CCCCCC')),('VALIGN',(0,0),(-1,-1),'TOP'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),6),('BOTTOMPADDING',(0,0),(-1,-1),6)]))
        story.extend([table,Spacer(1,9)]);continue
    if line.startswith('# '):story.append(Paragraph(inline(line[2:]),styles['ReportTitle']));i+=1;continue
    if line.startswith('## '):story.append(Paragraph(inline(line[3:]),styles['Section']));i+=1;continue
    if line.startswith('### '):
        heading=line[4:];story.append(Paragraph(inline(heading),styles['Subsection']))
        if heading.startswith('4.1.'):
            story.append(factory_diagram());story.append(Paragraph('Sơ đồ vai trò rút gọn; sơ đồ lớp đầy đủ trong Diagrams/patterns.mmd.',styles['Caption']))
        if heading.startswith('4.2.'):
            story.append(adapter_diagram());story.append(Paragraph('Mũi tên thể hiện sử dụng/hiện thực Target và ủy quyền Adaptee.',styles['Caption']))
        i+=1;continue
    paragraph=[line];i+=1
    while i<len(lines) and lines[i].strip() and not lines[i].startswith(('#','|','```')):paragraph.append(lines[i]);i+=1
    block=Paragraph(inline(' '.join(paragraph)),styles['BodyText'])
    if i<len(lines) and lines[i].startswith('```'): block.keepWithNext=True
    story.append(block)

def footer(canvas,doc):
    canvas.setFont('Report',9);canvas.setFillColor(colors.HexColor('#555555'))
    canvas.drawString(72,35,'Nhóm 07 - Báo cáo Design Pattern')
    canvas.drawRightString(540,35,str(doc.page))

pdf=DEST/'Group07-DesignPattern-Report.pdf'
SimpleDocTemplate(str(pdf),pagesize=letter,rightMargin=72,leftMargin=72,topMargin=58,bottomMargin=55,title='Báo cáo phân tích và áp dụng Design Pattern - Nhóm 07',author='Nhóm 07').build(story,onFirstPage=footer,onLaterPages=footer)
# Validate moved files using platform-independent relative keys.
manifest=json.loads((DEST/'artifact-hashes.json').read_text(encoding='utf-8-sig'))
for path,expected in manifest.items():
    actual=hashlib.sha256((DEST/Path(path.replace('\\','/'))).read_bytes()).hexdigest()
    if actual.upper()!=expected.upper():raise RuntimeError('Artifact changed: '+path)
print('Created',pdf)
