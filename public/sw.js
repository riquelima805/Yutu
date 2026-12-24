// No account data, responses or credentials stored in Cache Storage.
self.addEventListener("fetch", (e) => {
  if (
    e.request.mode !== "navigate" ||
    e.request.method !== "GET" ||
    new URL(e.request.url).pathname !== "/"
  )
    return;
  e.respondWith(
    fetch(e.request).catch(
      () =>
        new Response(
          `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Yutu</title><body style="background:#102b42;color:white;font:18px system-ui;padding:10%"><h1>Yutu</h1><h2>Sem conexão</h2><p>Reconecte-se e confira o extrato antes de repetir qualquer operação.</p><a style="color:#baffd8" href="/">Tentar novamente</a></body></html>`,
          {
            headers: {
              "Content-Type": "text/html;charset=utf-8",
              "Cache-Control": "no-store",
            },
          },
        ),
    ),
  );
});
