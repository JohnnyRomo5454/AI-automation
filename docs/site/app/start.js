/* When the demo cannot open (an old browser, or a connection that failed), it says so instead of staying blank. */
(function () {
  function say(event) {
    // Only the code of the page counts: not a picture, nor a notice that the browser gives while the page works.
    var from = event.target;
    if (from && from !== window && from !== document && from.tagName !== "SCRIPT") return;
    if (/ResizeObserver/.test(event.message || "")) return;
    var app = document.getElementById("app");
    if (!app || app.querySelector("button")) return;
    var es = /^#?es/.test(location.hash || navigator.language);
    var p = document.createElement("p");
    p.setAttribute("role", "alert");
    p.style.cssText = "max-width:22em;margin:0;padding:15vh 24px;font-size:24px;line-height:1.4";
    p.textContent = es
      ? "La demo no pudo abrir. Recarga la página o ábrela en un navegador más nuevo."
      : "The demo could not open. Reload the page, or open it in a newer browser.";
    app.textContent = "";
    app.appendChild(p);
  }
  window.addEventListener("error", say, true);
  if (!("noModule" in document.createElement("script"))) document.addEventListener("DOMContentLoaded", say);
})();
