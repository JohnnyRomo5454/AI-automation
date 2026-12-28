"""Run against the local demo only, with Python Playwright and Chromium."""
from shutil import which
from time import time_ns
from playwright.sync_api import sync_playwright

origin = 'http://127.0.0.1:4310'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=which('chromium'))
    page = browser.new_page(viewport={'width': 320, 'height': 740})
    page.set_default_timeout(5000)
    page.goto(origin)
    assert page.get_by_text('DEMO', exact=True).is_visible()

    def check():
        assert page.locator("h1").count(), page.url
        assert page.evaluate("""() => document.documentElement.scrollWidth <= innerWidth &&
            [...document.querySelectorAll('article,section,button,h1,h2,p,nav,a,label')].every(
            e => !e.clientWidth || e.scrollWidth <= e.clientWidth + 1)"""), page.url

    def click(label):
        page.get_by_text(label, exact=True).first.click()
        check()

    click('Entrar')
    click('Prueba')
    email = str(time_ns())+'@demo.test'
    page.locator('[name=email]').fill(email)
    page.locator('textarea').fill("Visita " + "x"*400)
    click('Enviar mensaje')
    page.locator('form:has([value=approve]) textarea').fill('Hola Sara')
    click('Aprobar y enviar')
    click('Adelantar seguimiento')
    assert page.locator('article.out').count() == 2
    page.locator('[name=date]').fill('2028-11-10T14:00')
    page.locator('form:has([name=date]) [name=text]').fill('Visita')
    click('Agendar')
    click('Nueva factura')
    page.locator('[name=text]').fill('Servicio')
    page.locator('[name=amount]').fill('19.99')
    page.locator('[name=due]').fill('2020-01-01')
    click('Crear factura')
    href = page.get_by_text('PDF', exact=True).first.get_attribute('href')
    assert page.request.get(origin+href).body().startswith(b'%PDF')
    click('Marcar pagada')
    click('Resumen semanal')
    assert '19.99' in page.locator('body').inner_text()
    click('Seguimientos')
    click('Pausar')
    click('Reanudar')
    click('Ajustes')
    click('Guardar cambios')
    click('Clientes')
    page.locator('[name=q]').fill(email)
    click('Buscar')
    assert email.split('@')[0] not in page.url
    assert page.locator('.board article').count() == 1
    for width in [320, 375, 768, 1024, 1366]:
        page.set_viewport_size({'width': width, 'height': 870})
        for lang in ['es','en']:
            for path in ['', 'clients','inbox','follow','billing','week','settings','test']:
                page.goto(f'{origin}/{path}?lang={lang}')
                check()
    click('Sign out')
    assert page.request.get(origin+'/billing').status == 401
    print('OK')
