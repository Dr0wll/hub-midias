/* ---------- início ---------- */
iniciarDialogos();
iniciarAccordions();
iniciarSelects();
iniciarChaves();
iniciarNotif();
iniciarSync();
verificarLancamentos();
iniciarConcluidas();
iniciarBackup();
iniciarMassa();
iniciarVoltarTopo();
iniciarGestosModal();
iniciarDuelo();
montarCategorias();
iniciarFiltrosRecolhiveis();
montarBusca();
melhorarSelects(document);
restaurarEstadoInicial();
iniciarConquistasSteam();
render();
window.addEventListener('resize', atualizarIndicadores);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(atualizarIndicadores);
requestAnimationFrame(() => requestAnimationFrame(() => {
  window.__anelPronto = true;
  renderStats();
}));
