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
iniciarConquistasSteam();
if (typeof ehDesktopApp === 'function' && ehDesktopApp() && typeof iniciarDesktopApp === 'function') iniciarDesktopApp();
render();
window.addEventListener('resize', atualizarIndicadores);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(atualizarIndicadores);
requestAnimationFrame(() => requestAnimationFrame(() => {
  window.__anelPronto = true;
  renderStats();
}));
