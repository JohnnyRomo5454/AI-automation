from playwright.sync_api import sync_playwright
from pathlib import Path
from secrets import token_hex
import subprocess,io,shutil,os
for var in list(os.environ):
 if var.startswith('PANEL_'): del os.environ[var]
from openpyxl import Workbook
slug='demo-'+token_hex(5)
def command(*args):
 return ['node','--import','tsx','scripts/business.ts',*args]
install=command('install',slug,'Taller Olivo','owner@olivo.test')
invalid=subprocess.run(install+['--zone','Invalid/City'],capture_output=True,text=True)
assert invalid.returncode!=0 and not Path('.panel/companies/'+slug+'.installing').exists()
created=subprocess.run(install,input="America/Chicago\n",text=True,capture_output=True,check=True)
assert 'Zona horaria' in created.stdout
s=subprocess.Popen(command('start',slug),stdout=subprocess.PIPE)
try:
 origin=s.stdout.readline().decode().strip()
 assert origin.startswith('http://127.')
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=shutil.which('chromium'))
  p=b.new_page(viewport={'width':320,'height':740})
  p.set_default_timeout(20000)
  def login(who,code):
   p.goto(origin)
   p.fill('[name=email]',who+'@olivo.test')
   p.fill('[name=invite]',code)
   p.fill('[name=password]',token_hex(20))
   p.click('button')
   assert p.locator('h1').count(),p.url
  login('owner',Path('.panel/companies/'+slug+'/invitation.txt').read_text())
  p.goto(origin+'/settings')
  assert p.locator('[name=zone]').input_value()=='America/Chicago'
  p.get_by_text('Invitar empleado',exact=True).click()
  p.fill('[name=name]','Emma')
  p.fill('[name=email]','emma@olivo.test')
  p.get_by_text('Invitar',exact=True).click()
  code=p.locator('code').first.inner_text()
  def click(label):
   if not p.get_by_text(label,exact=True).filter(visible=True).count() and p.locator('.mobile-menu').is_visible():
    p.locator('.mobile-menu').click()
   p.get_by_text(label,exact=True).filter(visible=True).first.click()
  def check():
   assert p.locator("h1").count(),p.url
   clipped=p.evaluate("""() => [...document.querySelectorAll("article,section,button,h1,h2,p,nav,a,label,summary")].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.tagName+':'+e.innerText.slice(0,40))""")
   assert not clipped,(p.url,clipped)
   assert p.evaluate('document.documentElement.scrollWidth<=innerWidth'),p.url
  click('Guardar')
  check()
  click('Contactos')
  book=Workbook()
  book.active.append(['Name','Email','Phone'])
  book.active.append(['Laura','laura@demo.test','+15125550109'])
  book.active.append(['Duplicado','LAURA@demo.test','+15125550110'])
  book.active.append(['Fila mala','bad',None])
  binary=io.BytesIO()
  book.save(binary)
  for i in range(2):
   click('Importar CSV o Excel')
   p.locator('input[type=file]').set_input_files(dict(name='demo.xlsx',mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer=binary.getvalue()))
   click('Vista previa')
   assert '4 · Correo' in p.inner_text('main')
   click('Importar filas válidas')
   check()
   assert p.get_by_text('Laura',exact=True).count()==1
  click('Conversaciones')
  click('Simular correo entrante')
  p.fill('[name=name]','Laura')
  p.fill('[name=email]','laura@demo.test')
  p.fill('textarea','Necesito una visita')
  click('Recibir')
  click('Aprobar y enviar')
  assert '1 / 500' in p.inner_text('body')
  click('Tratos')
  click('Nuevo trato')
  p.fill('[name=text]','Visita')
  p.fill('[name=amount]','35...99')
  click('Guardar')
  assert 'importe' in p.inner_text('main') and p.locator('[name=text]').first.input_value()=='Visita'
  p.fill('[name=amount]','35.99')
  click('Guardar')
  click('Mover')
  p.select_option('[name=stage]','Won')
  click('Guardar')
  assert p.locator('a[href^="/pdf"]').count()==1
  click('Marcar pagada')
  click('Tareas')
  assert 'crm-doc-' not in p.inner_text('body')
  click('Nueva tarea')
  p.fill('[name=text]','Confirmar visita')
  click('Guardar')
  click('Citas')
  click('Nueva cita')
  p.fill('[name=text]','Consulta')
  p.fill('[name=date]','2029-02-10T12:00')
  click('Guardar')
  for w in [320,375,768,1366]:
   p.set_viewport_size(dict(width=w,height=850))
   for lang in ['es','en']:
    for route in ['','clients','deals','tasks','calendar','inbox','reports','modules','settings']:
     p.goto(origin+'/'+route+'?lang='+lang)
     check()
  p.goto(origin)
  click('Salir')
  login('emma',code)
  assert p.request.get(origin+'/settings').status==403
  assert 'laura@demo.test' not in p.request.get(origin+'/export').text()
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  for w in [320,1366]:
   p.set_viewport_size(dict(width=w,height=850))
   for route in ['', 'clients','deals','inbox','tasks','calendar','reports','account']:
    p.goto(origin+'/'+route)
    check()
  print('OK')
finally:
 s.terminate();s.wait(30)
# A physical backup has no SQLite journal. Its restored test instance needs a fresh binding.
archive=subprocess.check_output(command("backup",slug),text=True).strip()
copy=slug+"-copy"
subprocess.run(command("restore",copy,archive),check=True)
subprocess.run(command("recover",copy),check=True)
print("RESTORE OK")
