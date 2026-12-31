export const campaignSteps = [
  { action: 'assert', selector: '.new-island:enabled', text: 'New settlement', timeoutMs: 16000 },
  {
    action: 'evaluate',
    expression: String.raw`(async () => {
      const response = await fetch('/assets/settlers-original/ui-manifest.json');
      if (!response.ok) throw new Error('Original interface manifest was not delivered');
      const manifest = await response.json();
      if (manifest.version !== 1 || manifest.images?.length !== 52) throw new Error('Invalid original interface manifest');
      const keys = new Set();
      await Promise.all(manifest.images.map(async entry => {
        if (keys.has(entry.key) || !/^ui\/[a-z0-9-]+\.png$/.test(entry.path)) throw new Error('Invalid original interface image identity');
        keys.add(entry.key);
        const image = new Image();
        image.src = '/assets/settlers-original/' + entry.path;
        await image.decode();
        if (image.naturalWidth !== entry.width || image.naturalHeight !== entry.height) throw new Error('Original interface dimensions differ: ' + entry.key);
      }));
      return { originalInterfaceImagesDecoded: keys.size };
    })()`,
  },
  { action: 'assert', selector: '.campaign-name', text: 'Generated landscape' },
  { action: 'assert', selector: '.map-location', text: 'Generated landscape' },
  {
    action: 'evaluate',
    expression: `(() => {
      const main = document.querySelector('.main-menu [aria-selected=true] img');
      const sub = document.querySelector('.category-list [aria-pressed=true] img');
      const hasImg = (src, name) => !!src && (src.endsWith('/' + name + '.webp') || src.endsWith('/' + name + '.png'));
      if (!hasImg(main?.src, 'build-active') || !hasImg(sub?.src, 'build-resources-active')) throw new Error('Initial original menu art does not follow the open menu');
      return true;
    })()`,
  },
  { action: 'click', selector: '.main-menu button', text: 'Goods' },
  {
    action: 'evaluate',
    expression: `(() => {
      const mainSrc = document.querySelector('.main-menu [aria-selected=true] img')?.src ?? '';
      const subSrc = document.querySelector('.category-list [aria-pressed=true] img')?.src ?? '';
      if (!(mainSrc.endsWith('/goods-active.webp') || mainSrc.endsWith('/goods-active.png')) || !(subSrc.endsWith('/goods-stock-active.webp') || subSrc.endsWith('/goods-stock-active.png'))) throw new Error('Goods art does not follow the open menu');
      return true;
    })()`,
  },
  { action: 'click', selector: '.category-list button', text: 'Transport' },
  {
    action: 'evaluate',
    expression: `(() => {
      const subSrc = document.querySelector('.category-list [aria-pressed=true] img')?.src ?? '';
      if (!(subSrc.endsWith('/goods-transport-active.webp') || subSrc.endsWith('/goods-transport-active.png'))) throw new Error('Transport art does not follow the open submenu');
      return true;
    })()`,
  },
  { action: 'click', selector: '.main-menu button', text: 'Settlers' },
  {
    action: 'evaluate',
    expression: `(() => {
      const mainSrc = document.querySelector('.main-menu [aria-selected=true] img')?.src ?? '';
      const subSrc = document.querySelector('.category-list [aria-pressed=true] img')?.src ?? '';
      if (!(mainSrc.endsWith('/settlers-active.webp') || mainSrc.endsWith('/settlers-active.png')) || !(subSrc.endsWith('/settlers-statistics-active.webp') || subSrc.endsWith('/settlers-statistics-active.png'))) throw new Error('Settler art does not follow the open menu');
      return true;
    })()`,
  },
  { action: 'click', selector: '.category-list button', text: 'Production statistics' },
  { action: 'assert', selector: '.production-statistics h2', text: 'Production statistics' },
  {
    action: 'evaluate',
    expression: `(async () => {
      const image = document.querySelector('.category-list [aria-pressed=true] img');
      await image.decode();
      if (!(image.src.endsWith('/settlers-production-active.webp') || image.src.endsWith('/settlers-production-active.png'))) throw new Error('Production art does not follow its submenu');
      const rows = [...document.querySelectorAll('.production-table tbody tr')];
      if (!rows.length || !rows.some(row => Number(row.querySelector('[data-figure=stock]').textContent) > 0)) throw new Error('Starting stock is missing from production statistics');
      if (rows.some(row => Number(row.querySelector('[data-figure=produced]').textContent) !== 0)) throw new Error('Starting goods were counted as production');
      return { productionRows: rows.length, startingStockIsNotProduction: true };
    })()`,
  },
  { action: 'click', selector: '.main-menu button', text: 'Goods' },
  {
    action: 'evaluate',
    expression: `(() => {
      const subSrc = document.querySelector('.category-list [aria-pressed=true] img')?.src ?? '';
      if (!(subSrc.endsWith('/goods-transport-active.webp') || subSrc.endsWith('/goods-transport-active.png'))) throw new Error('Returning to Goods lost its original submenu art');
      return true;
    })()`,
  },
  { action: 'click', selector: '.main-menu button', text: 'Settlers' },
  { action: 'assert', selector: '.production-statistics h2', text: 'Production statistics' },
  { action: 'click', selector: '.main-menu button', text: 'Buildings' },
  {
    action: 'evaluate',
    expression: `(async () => {
      const sidebar = document.querySelector('.original-panel').getBoundingClientRect();
      const map = document.querySelector('.map-region').getBoundingClientRect();
      if (sidebar.left !== 0 || map.left !== 0 || sidebar.right >= map.right) throw new Error('Desktop control panel does not overlay the left of the full map');
      await Promise.all([...document.querySelectorAll('.main-menu img, .category-list img')].map(image => image.decode()));
      const subSrc = document.querySelector('.category-list [aria-pressed=true] img')?.src ?? '';
      if (!(subSrc.endsWith('/build-resources-active.webp') || subSrc.endsWith('/build-resources-active.png'))) throw new Error('Returning to Buildings lost its original submenu art');
      return { originalMenuImagesDecoded: 7, panelOnLeft: true };
    })()`,
  },
  // Choosing a building moves the keyboard cursor to the nearest valid site.
  { action: 'click', selector: '.building-choice', text: 'Sawmill' },
  { action: 'press', key: 'Enter' },
  { action: 'assert', selector: '[role=status]', text: 'Sawmill site placed.' },
  { action: 'assert', selector: '.settlement-count', text: '2 buildings' },
  { action: 'click', selector: '.map-button', text: '4x' },
  { action: 'assert', selector: '.map-button[aria-pressed=true]', text: '4x' },
  { action: 'wait', ms: 1200 },
  { action: 'click', selector: '.map-button', text: 'Pause' },
  { action: 'assert', selector: '.map-button[aria-pressed=true]', text: 'Play' },
  { action: 'click', selector: 'header button', text: 'Save' },
  { action: 'assert', selector: '[role=status]', text: 'Settlement saved on this device.', timeoutMs: 2000 },
  { action: 'evaluate', expression: 'location.reload(); true' },
  { action: 'assert', selector: '[role=status]', text: 'Your settlement has been restored.', timeoutMs: 16000 },
  { action: 'assert', selector: '.settlement-count', text: '2 buildings' },
  { action: 'focus', selector: 'header button', text: 'Sound off' },
  { action: 'press', key: 'Enter' },
  // Observe completion of the first ambience fetch and decode.
  { action: 'assert', selector: 'header button', text: 'Sound on', timeoutMs: 2000 },
  { action: 'focus', selector: 'header button', text: 'Sound on' },
  { action: 'press', key: 'Enter' },
  { action: 'assert', selector: 'header button', text: 'Sound off', timeoutMs: 2000 },
  { action: 'click', selector: '.building-choice', text: "Woodcutter's hut" },
  { action: 'evaluate', expression: "dispatchEvent(new PageTransitionEvent('pagehide')); true" },
  { action: 'assert', selector: '[role=status]', text: 'Settlement saved on this device.', timeoutMs: 2000 },
  { action: 'evaluate', expression: "dispatchEvent(new PageTransitionEvent('pageshow')); true" },
  { action: 'click', selector: 'header button', text: 'New settlement' },
  { action: 'click', selector: '.restart-panel button', text: 'Original tutorial map' },
  { action: 'assert', selector: '.campaign-name', text: 'Original tutorial map', timeoutMs: 10000 },
  { action: 'assert', selector: '.map-location', text: 'Original tutorial map' },
  { action: 'assert', selector: '.population strong', text: '51' },
  { action: 'click', selector: 'header button', text: 'Save' },
  { action: 'assert', selector: '[role=status]', text: 'Settlement saved on this device.', timeoutMs: 2000 },
  { action: 'evaluate', expression: 'location.reload(); true' },
  { action: 'assert', selector: '.campaign-name', text: 'Original tutorial map', timeoutMs: 10000 },
  { action: 'assert', selector: '.map-location', text: 'Original tutorial map' },
  { action: 'assert', selector: '[role=status]', text: 'Your settlement has been restored.', timeoutMs: 2000 },

]
