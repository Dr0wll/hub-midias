/* ---------- início ---------- */
if (typeof sanitizarBootLocal === 'function') {
  try {
    const bootLimpo = sanitizarBootLocal({edicoes, novos, capas, colecoes, perfil, fontes: configFontes});
    edicoes = bootLimpo.edicoes;
    novos = bootLimpo.novos;
    capas = bootLimpo.capas;
    colecoes = bootLimpo.colecoes;
    perfil = bootLimpo.perfil;
    if (bootLimpo.fontes && Object.keys(bootLimpo.fontes).length) configFontes = bootLimpo.fontes;
    if (typeof recarregarItens === 'function') recarregarItens();
  } catch {}
}
iniciarDialogos();
iniciarAccordions();
iniciarSelects();
iniciarChaves();
iniciarNotif();
iniciarSync();
iniciarConcluidas();
iniciarBackup();
iniciarMassa();
iniciarVoltarTopo();
iniciarGestosModal();
iniciarDuelo();
montarCategorias();
montarBusca();
melhorarSelects(document);
restaurarEstadoInicial();
verificarLancamentos();
if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
iniciarExtras();
if ('serviceWorker' in navigator) {
  const tinhaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let recarregou = false;
  let reloadPendente = false;
  const tentarReloadSW = () => {
    if (!reloadPendente || recarregou) return;
    if (document.querySelector('dialog[open]')) return;
    recarregou = true;
    location.reload();
  };
  document.querySelectorAll('dialog').forEach(dlg => {
    dlg.addEventListener('close', () => setTimeout(tentarReloadSW, 150));
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!tinhaControlador || recarregou) return;
    if (document.querySelector('dialog[open]')) {
      reloadPendente = true;
      if (typeof toast === 'function') toast('Nova versão pronta — será aplicada ao fechar esta janela.');
    } else {
      recarregou = true;
      location.reload();
    }
  });
}
iniciarConquistasSteam();
render();
window.addEventListener('resize', atualizarIndicadores);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(atualizarIndicadores);
requestAnimationFrame(() => requestAnimationFrame(() => {
  window.__anelPronto = true;
  renderStats();
}));
