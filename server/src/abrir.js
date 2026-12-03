const { exec } = require('child_process');

// Abre o endereço no Chrome; se não houver Chrome, usa o navegador por omissão.
function abrirNoChrome(url) {
  const comandos =
    process.platform === 'win32'
      ? [`start "" chrome "${url}"`, `start "" "${url}"`]
      : process.platform === 'darwin'
      ? [`open -a "Google Chrome" "${url}"`, `open "${url}"`]
      : [`google-chrome "${url}"`, `xdg-open "${url}"`];

  const tentar = (i) => {
    if (i >= comandos.length) return;
    exec(comandos[i], (erro) => {
      if (erro) tentar(i + 1);
    });
  };
  tentar(0);
}

module.exports = { abrirNoChrome };