import sys, datetime
from docx import Document
from docx.shared import Pt, RGBColor, Inches
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.oxml import OxmlElement
GOLD=RGBColor(0x7A,0x5E,0x28); DARK=RGBColor(0x1A,0x1A,0x1A); GREY=RGBColor(0x55,0x55,0x55)
d=Document()
for s in d.sections:
    s.left_margin=s.right_margin=Inches(1); s.top_margin=s.bottom_margin=Inches(0.9)
st=d.styles['Normal']; st.font.name='Calibri'; st.font.size=Pt(11); st.paragraph_format.space_after=Pt(6)
def shade(cell,hexc):
    tcPr=cell._tc.get_or_add_tcPr(); sh=OxmlElement('w:shd'); sh.set(qn('w:val'),'clear'); sh.set(qn('w:color'),'auto'); sh.set(qn('w:fill'),hexc); tcPr.append(sh)
def para(t,size=11,bold=False,color=DARK,italic=False,align=None,after=6):
    p=d.add_paragraph(); r=p.add_run(t); r.font.size=Pt(size); r.bold=bold; r.italic=italic; r.font.color.rgb=color
    if align: p.alignment=align
    p.paragraph_format.space_after=Pt(after); return p
lines=open(sys.argv[1]).read().splitlines(); i=0
while i<len(lines):
    L=lines[i]; i+=1
    if not L.strip(): continue
    if L.startswith('#T '): para(L[3:],24,True,DARK,after=2)
    elif L.startswith('#S '): para(L[3:],13,False,GOLD,after=10)
    elif L.startswith('#B '): para(L[3:],9.5,False,GREY,after=2)
    elif L.startswith('#R '):
        t=d.add_table(rows=1,cols=1); c=t.rows[0].cells[0]; shade(c,'F4EFE4')
        c.paragraphs[0].add_run(L[3:]).font.size=Pt(9.5); d.add_paragraph().paragraph_format.space_after=Pt(2)
    elif L.startswith('#F '): para(L[3:],8.5,False,GREY,italic=True,align=WD_ALIGN_PARAGRAPH.CENTER)
    elif L.startswith('## '):
        p=para(L[3:],14,True,GOLD,after=4); p.paragraph_format.space_before=Pt(12); p.paragraph_format.keep_with_next=True
    elif L=='#TABLE':
        rows=[]
        while lines[i]!='#ENDTABLE': rows.append(lines[i].split('|')); i+=1
        i+=1; t=d.add_table(rows=len(rows),cols=2); t.style='Table Grid'
        for r,row in enumerate(rows):
            for c,v in enumerate(row):
                cell=t.cell(r,c); cell.text=''; run=cell.paragraphs[0].add_run(v); run.font.size=Pt(10)
                if r==0: run.bold=True; shade(cell,'E8DCC2')
                elif c==0: run.bold=True
        for row in t.rows: row.cells[0].width=Inches(1.7); row.cells[1].width=Inches(4.8)
        d.add_paragraph().paragraph_format.space_after=Pt(2)
    elif L.startswith('#CHECK '):
        items=[]
        while lines[i]!='#ENDCHECK': items.append(lines[i][2:]); i+=1
        i+=1; t=d.add_table(rows=1,cols=1); c=t.rows[0].cells[0]; shade(c,'F4EFE4')
        r=c.paragraphs[0].add_run(L[7:]); r.bold=True; r.font.size=Pt(10.5)
        for it in items:
            p=c.add_paragraph(); rr=p.add_run('☐  '+it); rr.font.size=Pt(10); p.paragraph_format.space_after=Pt(3)
        d.add_paragraph().paragraph_format.space_after=Pt(2)
    elif L.startswith('- '): p=d.add_paragraph(L[2:],style='List Bullet'); p.paragraph_format.space_after=Pt(3)
    elif L[:2] in [f'{n}.' for n in range(1,10)]: p=d.add_paragraph(L[3:],style='List Number'); p.paragraph_format.space_after=Pt(3)
    else: para(L)
cp=d.core_properties; cp.author='Phillip Wikes'; cp.title='Who Said the Agent Could Do That?'; cp.comments=''; cp.last_modified_by='Phillip Wikes'
cp.created=cp.modified=datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
d.save(sys.argv[2])
