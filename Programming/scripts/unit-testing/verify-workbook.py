"""Read-only validation. Requires openpyxl; does not author/overwrite workbook."""
from pathlib import Path
import openpyxl, json, zipfile, re, hashlib
path=Path('UnitTesting/TestPlan/TEAM-07TestPlan-UnitTest-Ver1.0.xlsx')
wb=openpyxl.load_workbook(path,data_only=False);cache=openpyxl.load_workbook(path,data_only=True)
expected=['Cover','Instructions','Table of Contents','Introduction','Overall Description','Testing Approach Strategy','Unit Testing Summary','Test Case Details']
assert wb.sheetnames==expected,wb.sheetnames
cases=json.loads(Path('Programming/tests/evidence/test-cases.json').read_text(encoding='utf8'))
details=wb['Test Case Details']
for row,c in enumerate(cases,3):
    assert details.cell(row,1).value==c['id']
    assert all(details.cell(row,col).value is not None for col in range(1,10)),row
    assert details.cell(row,8).value==c['pass']
summary=wb['Unit Testing Summary'];cached=cache['Unit Testing Summary']
counts={}
for col in range(4,27):
    uc='UC'+str(col-3).zfill(2);assert summary.cell(4,col).value==uc
    count=sum(uc in c['useCases'] for c in cases);assert cached.cell(5,col).value==count,(uc,cached.cell(5,col).value,count)
    counts[uc]=count
errors=[];placeholders=[]
for sheet in wb:
    for row in sheet:
        for cell in row:
            if cell.data_type=='e':errors.append((sheet.title,cell.coordinate,cell.value))
            if isinstance(cell.value,str) and re.search(r'UC00[1-5]|UT00[1-9]|<Identify|<Describe|<Mark|<Listing|<Briefly',cell.value,re.I):placeholders.append((sheet.title,cell.coordinate,cell.value))
assert not errors,errors
for sheet in cache:
    for row in sheet:
        for cell in row:
            if cell.data_type=='e':errors.append((sheet.title,cell.coordinate,cell.value))
assert not errors,errors
assert not placeholders,placeholders
with zipfile.ZipFile(path) as z:
    drawings=[n for n in z.namelist() if re.fullmatch(r'xl/drawings/drawing\d+\.xml',n)]
    joined='\n'.join(z.read(n).decode('utf8') for n in drawings)
    team=json.loads(Path('Programming/scripts/unit-testing/team.json').read_text(encoding='utf8'))
    assert all(t['name'] in joined and t['studentId'] in joined for t in team)
result={'worksheets':wb.sheetnames,'testCases':len(cases),'matrixCounts':counts,'formulaErrors':errors,'instructionalPlaceholders':placeholders,'unicodeCoverMembers':True,'sha256':hashlib.sha256(path.read_bytes()).hexdigest(),'check':'Read-only openpyxl after artifact-tool authoring + native Excel recalculation/export'}
Path('Programming/tests/evidence/workbook-validation.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps(result,ensure_ascii=True))
