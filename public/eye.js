// Botón de ojo en todos los campos de contraseña (tabla pública, panel y login)
(function(){
  const svg = d => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const EYE = svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>');
  const EYE_OFF = svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/><path d="M4 4l16 16"/>');

  document.querySelectorAll('input[type=password]').forEach(input=>{
    const box = document.createElement('span');
    box.className = 'passbox';
    input.before(box);
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'eye';
    box.append(input, btn);
    const show = on => {
      input.type = on ? 'text' : 'password';
      btn.innerHTML = on ? EYE_OFF : EYE;
      btn.title = on ? 'Ocultar contraseña' : 'Mostrar contraseña';
      btn.setAttribute('aria-label', btn.title);
    };
    show(false);
    btn.addEventListener('click',()=>show(input.type==='password'));
    // Al cerrar la ventana o enviar el formulario vuelve a quedar oculta
    input.closest('dialog')?.addEventListener('close',()=>show(false));
    input.form?.addEventListener('submit',()=>show(false));
  });
})();
