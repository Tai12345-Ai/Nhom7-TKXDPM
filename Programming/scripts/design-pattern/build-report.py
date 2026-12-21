"""Render the repository's Design Pattern report. Requires reportlab and pypdfium2 for QA."""
from pathlib import Path
import html
import math
import re
import textwrap
from reportlab.lib import colors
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
    names = ['times.ttf', 'timesbd.ttf', 'timesi.ttf', 'consola.ttf'] if 'Windows' in str(folder) else ['DejaVuSerif.ttf', 'DejaVuSerif-Bold.ttf', 'DejaVuSerif-Italic.ttf', 'DejaVuSansMono.ttf']
    if all((folder / n).exists() for n in names):
        for label, name in zip(['Report', 'ReportBold', 'ReportItalic', 'Code'], names):
            pdfmetrics.registerFont(TTFont(label, str(folder / name)))
        break
else:
    raise RuntimeError('Install a Unicode TrueType font family (Times New Roman or DejaVu).')
pdfmetrics.registerFontFamily('Report', normal='Report', bold='ReportBold', italic='ReportItalic', boldItalic='ReportBold')

styles = getSampleStyleSheet()
for name in ['Normal', 'BodyText']:
    styles[name].fontName = 'Report'
    styles[name].fontSize = 10.6
    styles[name].leading = 13.8
    styles[name].spaceAfter = 5.0
    styles[name].allowWidows = 0
    styles[name].allowOrphans = 0
styles.add(ParagraphStyle('ReportTitle', fontName='ReportBold', fontSize=17, leading=20.5, spaceAfter=6))
styles.add(ParagraphStyle('Section', fontName='ReportBold', fontSize=13.5, leading=17, spaceBefore=10, spaceAfter=6, keepWithNext=True))
styles.add(ParagraphStyle('Subsection', fontName='ReportBold', fontSize=11.6, leading=15, spaceBefore=8, spaceAfter=4.5, keepWithNext=True))
styles.add(ParagraphStyle('BulletItem', parent=styles['BodyText'], leftIndent=14, firstLineIndent=-10, spaceAfter=3.5))
styles.add(ParagraphStyle('Cell', fontName='Report', fontSize=9.0, leading=11.4, spaceAfter=0))
styles.add(ParagraphStyle('CellHeader', fontName='ReportBold', fontSize=9.0, leading=11.4, spaceAfter=0))
styles.add(ParagraphStyle('Caption', fontName='ReportItalic', fontSize=9.0, leading=11.4, spaceAfter=6))
styles.add(ParagraphStyle('Snippet', fontName='Code', fontSize=7.6, leading=9.6, backColor=colors.HexColor('#F4F4F4'), borderPadding=5.5, spaceBefore=2.5, spaceAfter=7))


def inline(value, code_size=8.6):
    codes = []

    def stash(match):
        codes.append(f'<font name="Code" size="{code_size}">{html.escape(match.group(1))}</font>')
        return f'\x00CODE{len(codes) - 1}\x00'

    masked = re.sub(r'`([^`]+)`', stash, value)
    escaped = html.escape(masked)
    escaped = re.sub(r'\*\*([^*]+)\*\*', r'<b>\1</b>', escaped)
    escaped = re.sub(r'\*([^*]+)\*', r'<i>\1</i>', escaped)
    for idx, snippet in enumerate(codes):
        escaped = escaped.replace(f'\x00CODE{idx}\x00', snippet)
    return escaped


def arrow(d, x1, y1, x2, y2):
    """Draw a straight arrow with an aligned arrowhead for any angle."""
    stroke = colors.HexColor('#555555')
    d.add(Line(x1, y1, x2, y2, strokeColor=stroke, strokeWidth=0.75))
    dx, dy = x2 - x1, y2 - y1
    length = math.hypot(dx, dy)
    if length < 1e-6:
        return
    ux, uy = dx / length, dy / length
    px, py = -uy, ux
    size, half = 5.2, 2.3
    bx, by = x2 - ux * size, y2 - uy * size
    d.add(Polygon([x2, y2, bx + px * half, by + py * half, bx - px * half, by - py * half], fillColor=stroke, strokeColor=None))


def box(d, x, y, w, label, sub='', h=32):
    d.add(Rect(x, y, w, h, strokeColor=colors.HexColor('#888888'), fillColor=colors.HexColor('#F8F8F8'), strokeWidth=0.6))
    d.add(String(x + w / 2, y + h - 13, label, fontName='ReportBold', fontSize=8.2, textAnchor='middle'))
    if sub:
        d.add(String(x + w / 2, y + 6.5, sub, fontName='Report', fontSize=7.5, textAnchor='middle'))


def factory_diagram():
    stroke = colors.HexColor('#555555')
    d = Drawing(468, 114)
    box(d, 0, 78, 146, 'ProductManagementController', 'Client')
    box(d, 164, 78, 140, 'MediaProductCreator', 'Creator: createHandler()')
    box(d, 322, 78, 146, 'MediaTypeHandler', 'Product interface')
    arrow(d, 146, 94, 164, 94)
    arrow(d, 304, 94, 322, 94)
    d.add(Line(54, 60, 414, 60, strokeColor=stroke, strokeWidth=0.75))
    arrow(d, 234, 60, 234, 78)
    for x, creator, handler in [
        (0, 'BookCreator', 'creates BookHandler'),
        (120, 'CDCreator', 'creates CDHandler'),
        (240, 'DVDCreator', 'creates DVDHandler'),
        (360, 'NewspaperCreator', 'creates NewspaperHandler'),
    ]:
        box(d, x, 8, 108, creator, handler)
        d.add(Line(x + 54, 40, x + 54, 60, strokeColor=stroke, strokeWidth=0.75))
    return d


def adapter_diagram():
    d = Drawing(468, 178)
    box(d, 0, 142, 218, 'PayPalPaymentMethod / PayOrderController', 'Clients (+ ReconciliationJob, OrderReview)')
    box(d, 250, 142, 218, 'VietQRPaymentMethod', 'Client (PaymentMethodStrategy)')
    box(d, 0, 95, 218, 'IPaymentCard', 'Target interface')
    box(d, 250, 95, 218, 'IPaymentQRCode', 'Target interface')
    arrow(d, 109, 142, 109, 127)
    arrow(d, 359, 142, 359, 127)
    box(d, 0, 48, 218, 'PayPalPaymentService', 'Object Adapter implements IPaymentCard')
    box(d, 250, 48, 218, 'VietQRPaymentService', 'Object Adapter implements IPaymentQRCode')
    arrow(d, 109, 80, 109, 95)
    arrow(d, 359, 80, 359, 95)
    box(d, 0, 1, 218, 'PayPalOrdersClient / PaymentsClient', 'Adaptees; mapping: PayPalMapper')
    box(d, 250, 1, 218, 'VietQRApiClient', 'Adaptee; mapping: VietQRPaymentMapper')
    arrow(d, 109, 48, 109, 33)
    arrow(d, 359, 48, 359, 33)
    return d


def strategy_diagram():
    stroke = colors.HexColor('#555555')
    d = Drawing(468, 114)
    box(d, 0, 78, 192, 'PayOrderController', 'Context: initiate(), getPaymentMethods()')
    box(d, 224, 78, 244, 'PaymentMethodStrategy', 'Interface: gateway, availability(), prepare()')
    arrow(d, 192, 94, 224, 94)
    d.add(Line(119, 60, 349, 60, strokeColor=stroke, strokeWidth=0.75))
    arrow(d, 346, 60, 346, 78)
    box(d, 16, 8, 206, 'VietQRPaymentMethod', 'ConcreteStrategy -> IPaymentQRCode')
    box(d, 246, 8, 206, 'PayPalPaymentMethod', 'ConcreteStrategy -> IPaymentCard')
    d.add(Line(119, 40, 119, 60, strokeColor=stroke, strokeWidth=0.75))
    d.add(Line(349, 40, 349, 60, strokeColor=stroke, strokeWidth=0.75))
    return d


def table_widths(headers):
    cols = len(headers)
    if cols == 3:
        if headers[0] == 'Khía cạnh':
            return [62, 203, 203]
        if headers[1] == 'Nguyên lý SOLID':
            return [176, 92, 200]
        if headers[0] == 'Thành phần GoF':
            return [98, 204, 166]
    if cols == 4:
        return [64, 134, 140, 130]
    return [468 / cols] * cols


lines = (DEST / 'Report.md').read_text(encoding='utf-8').splitlines()
story = []
i = 0
while i < len(lines):
    line = lines[i]
    if not line.strip():
        i += 1
        continue
    if line.startswith('```'):
        code = []
        i += 1
        while i < len(lines) and not lines[i].startswith('```'):
            code.extend(textwrap.wrap(lines[i], width=96, replace_whitespace=False, drop_whitespace=False) or [''])
            i += 1
        story.append(KeepTogether([Preformatted('\n'.join(code), styles['Snippet'])]))
        i += 1
        continue
    if line.startswith('|'):
        raw_rows = []
        while i < len(lines) and lines[i].startswith('|'):
            cells = [s.strip() for s in lines[i].strip().strip('|').split('|')]
            if not all(re.fullmatch(r':?-+:?', s or ' ') for s in cells):
                raw_rows.append(cells)
            i += 1
        data = [
            [Paragraph(inline(c, code_size=7.7), styles['CellHeader'] if r_idx == 0 else styles['Cell']) for c in row]
            for r_idx, row in enumerate(raw_rows)
        ]
        table = Table(data, colWidths=table_widths(raw_rows[0]), repeatRows=1, hAlign='LEFT')
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#E8E8E8')),
            ('GRID', (0, 0), (-1, -1), 0.4, colors.HexColor('#CCCCCC')),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'),
            ('LEFTPADDING', (0, 0), (-1, -1), 5.5),
            ('RIGHTPADDING', (0, 0), (-1, -1), 5.5),
            ('TOPPADDING', (0, 0), (-1, -1), 4.5),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4.5),
        ]))
        if len(data) <= 5:
            story.append(KeepTogether([table, Spacer(1, 7)]))
        else:
            story.extend([table, Spacer(1, 7)])
        continue
    if line.startswith('# '):
        story.append(Paragraph(inline(line[2:]), styles['ReportTitle']))
        i += 1
        continue
    if line.startswith('## '):
        story.append(Paragraph(inline(line[3:]), styles['Section']))
        i += 1
        continue
    if line.startswith('### '):
        heading = line[4:]
        heading_para = Paragraph(inline(heading), styles['Subsection'])
        if heading.startswith('4.1.'):
            story.append(KeepTogether([
                heading_para,
                factory_diagram(),
                Paragraph('Hình 1: Vai trò Factory Method trong manager/media/ (chi tiết đầy đủ trong Diagrams/patterns.mmd).', styles['Caption']),
            ]))
        elif heading.startswith('4.2.'):
            story.append(KeepTogether([
                heading_para,
                adapter_diagram(),
                Paragraph('Hình 2: Quan hệ Client – Target – Adapter – Adaptee thực tế trong phân hệ thanh toán.', styles['Caption']),
            ]))
        elif heading.startswith('4.3.'):
            story.append(KeepTogether([
                heading_para,
                strategy_diagram(),
                Paragraph('Hình 3: Strategy tách bước kiểm tra khả dụng và chuẩn bị giao dịch khỏi PayOrderController.', styles['Caption']),
            ]))
        else:
            story.append(heading_para)
        i += 1
        continue
    if line.startswith('- '):
        bullet = [line[2:].strip()]
        i += 1
        while i < len(lines) and lines[i].strip() and not lines[i].startswith(('#', '|', '```', '- ')):
            bullet.append(lines[i].strip())
            i += 1
        story.append(Paragraph('&bull;&nbsp;&nbsp;' + inline(' '.join(bullet)), styles['BulletItem']))
        continue
    paragraph = [line]
    i += 1
    while i < len(lines) and lines[i].strip() and not lines[i].startswith(('#', '|', '```', '- ')):
        paragraph.append(lines[i])
        i += 1
    block = Paragraph(inline(' '.join(paragraph)), styles['BodyText'])
    if i < len(lines) and lines[i].startswith('```'):
        block.keepWithNext = True
    story.append(block)


def footer(canvas, doc):
    canvas.setFont('Report', 9)
    canvas.setFillColor(colors.HexColor('#555555'))
    canvas.drawString(72, 30, 'Nhóm 07 – Báo cáo Design Pattern (AIMS)')
    canvas.drawRightString(540, 30, str(doc.page))


pdf = DEST / 'Group07-DesignPattern-Report.pdf'
SimpleDocTemplate(
    str(pdf),
    pagesize=letter,
    rightMargin=72,
    leftMargin=72,
    topMargin=42,
    bottomMargin=42,
    title='Báo cáo phân tích và áp dụng Design Pattern - Nhóm 07',
    author='Nhóm 07',
).build(story, onFirstPage=footer, onLaterPages=footer)

print('Created', pdf)
