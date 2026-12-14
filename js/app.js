/* ---------- início ---------- */
iniciarDialogos();
iniciarAccordions();
iniciarSelects();
iniciarChaves();
iniciarNotif();
iniciarSocial();
iniciarCodigoSecreto();
iniciarSync();
verificarLancamentos();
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
if (typeof garantirIdsEstaveis === 'function') garantirIdsEstaveis();
iniciarExtras();
if ('serviceWorker' in navigator) {
  const tinhaControlador = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  let recarregou = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (tinhaControlador && !recarregou) { recarregou = true; location.reload(); }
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
