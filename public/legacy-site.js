if (!window.chrome?.webview) {
  const target = new URL(document.currentScript.dataset.origin);
  target.pathname = /^\/privacidade\.html\/?$/i.test(location.pathname) ? "/privacidade.html" : "/";
  target.search = location.search;
  target.hash = location.hash;
  location.replace(target.href);
}
