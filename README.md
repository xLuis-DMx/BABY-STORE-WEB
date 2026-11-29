# BABY-STORE-WEB

Tienda virtual de ropa infantil para niños y niñas, desarrollada con **HTML5**, **CSS3** y **JavaScript puro (Vanilla JS)** conectada a Google Sheets.

## Características
- Catálogo dinámico conectado a Google Sheets (formato CSV público).
- Filtrado automático de productos con `Estado = Disponible` (los productos con `Estado = Agotado` se ocultan).
- Categorías: `Niños`, `Niñas`, `Conjuntos`, `Unisex`.
- Buscador de productos por nombre.
- Precios en Soles peruanos (`S/`).
- Carrito de compras con envío de pedido por WhatsApp.

## Estructura
- `index.html`
- `css/styles.css`
- `js/config.js`
- `js/sheets.js`
- `js/products.js`
- `js/cart.js`
- `js/app.js`
- `assets/img/`

## Ejecución local
Inicia un servidor HTTP local en la raíz del proyecto, por ejemplo:

```powershell
python -m http.server 5500
```

Luego abre `http://localhost:5500` en tu navegador.
