(() => {
  const AGENT = 'http://localhost:17890';
  const request = async (url, options = {}) => {
    const response = await fetch(url, { ...options, mode: 'cors', targetAddressSpace: 'loopback' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.ok === false) throw new Error(result.error || `Thermal agent returned ${response.status}`);
    return result;
  };
  const choosePrinter = async () => {
    // Always refresh from the live Windows spooler. Never trust a cached queue
    // name: renamed or removed queues can cause Win32 OpenPrinter error 1801.
    const result = await request(`${AGENT}/printers`);
    const printers = Array.isArray(result.printers) ? result.printers : [];
    const physical = printers.filter(p => p.name && !/Microsoft Print to PDF|Microsoft XPS|OneNote|Fax|Send to OneNote/i.test(p.name));
    if (!physical.length) throw new Error('Windows reports no installed physical printer queues. Check the Xprinter installation in Windows.');
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('uniquepos.thermalPrinter') || 'null'); } catch {}
    const savedMatch = saved?.printerName && physical.find(p => p.name.toLowerCase() === String(saved.printerName).toLowerCase());
    const thermal = physical.find(p => /thermal|receipt|pos|rongta|xprinter|epson|zywell|zjiang|sunmi|bixolon|star|tvs|80mm/i.test(p.name + ' ' + (p.driverName || '')));
    const selected = savedMatch?.name || thermal?.name || physical.find(p => p.isDefault)?.name || physical[0].name;
    localStorage.setItem('uniquepos.thermalPrinter', JSON.stringify({ printerName: selected }));
    return selected;
  };
  const directPrint = async (child) => {
    const html = child?.document?.documentElement?.outerHTML || '';
    if (!/80mm/i.test(html) || !/Receipt/i.test(child?.document?.title || '')) return false;
    const text = child.document.body?.innerText || '';
    if (!text.trim()) throw new Error('Receipt preview is empty.');
    const printerName = await choosePrinter();
    await request(`${AGENT}/print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, columns: 48, printerName })
    });
    try { child.close(); } catch {}
    return true;
  };
  const nativeOpen = window.open.bind(window);
  window.open = function (...args) {
    const child = nativeOpen(...args);
    if (!child) return child;
    try {
      const originalPrint = child.print.bind(child);
      child.print = async function () {
        try {
          if (await directPrint(child)) return;
        } catch (error) {
          alert(`Thermal printer is not ready.\n\n${error?.message || error}\n\nStart the UniquePOS Thermal Print Agent on this POS computer and make sure the thermal printer is installed in Windows.`);
          return;
        }
        originalPrint();
      };
    } catch {}
    return child;
  };
})();
