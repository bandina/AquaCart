const models = [
  ['Purifiers','Compact RO',7499,'6 L','8 L','10 L'],
  ['Purifiers','PureFlow RO + UV',10499,'8 L','10 L'],
  ['Purifiers','Edge RO + UF',11499,'7 L','9 L'],
  ['Purifiers','Steel RO + UV',13499,'8 L','12 L'],
  ['Purifiers','AquaShield UV',6199,'5 L','7 L'],
  ['Dispensers','Top-load floor dispenser',7999,'Hot & cold','Cooling only'],
  ['Dispensers','Bottom-load dispenser',9999,'Hot & cold','Three temperatures'],
  ['Dispensers','Countertop dispenser',4999,'Hot & ambient','Hot & cold'],
  ['Dispensers','Silver floor dispenser',8999,'Hot & cold','Three temperatures'],
  ['Dispensers','Desktop bottle dispenser',2499,'5 L bottle','8 L bottle'],
  ['Pumps','RO booster pump',1099,'75 GPD','100 GPD','150 GPD'],
  ['Pumps','Steel RO booster pump',1499,'100 GPD','150 GPD'],
  ['Pumps','Diaphragm transfer pump',1999,'12 V','24 V'],
  ['Pumps','Inline booster pump',2399,'22 W','35 W'],
  ['Pumps','Compact pressure pump',2699,'1.2 L/min','2 L/min'],
  ['Filters','Ribbed sediment cartridge',199,'5 micron','10 micron','20 micron'],
  ['Filters','Granular carbon cartridge',349,'10 inch','12 inch'],
  ['Filters','Inline carbon filter',399,'1/4 inch','3/8 inch'],
  ['Filters','RO membrane and housing',799,'75 GPD','100 GPD','150 GPD'],
  ['Filters','Mineral cartridge',499,'10 inch','12 inch'],
  ['Spares','Chrome drinking-water faucet',549,'Short neck','Long neck'],
  ['Spares','Quick-connect elbow',69,'1/4 inch','3/8 inch'],
  ['Spares','Water supply tubing coil',129,'3 m','5 m','10 m'],
  ['Spares','RO power adapter',499,'24 V / 1 A','24 V / 2 A'],
  ['Spares','Inline shutoff valve',149,'1/4 inch','3/8 inch']
];
export const categories = ['All', ...new Set(models.map(([category]) => category))];
export const catalog = models.flatMap(([category,name,price,...variants], i) =>
  variants.map((variant,j) => {
    const retail = price + j * Math.max(20, Math.round(price * 0.12));
    return { id: `AQ-${String(i+1).padStart(2,'0')}-${j+1}`, name: `${name} · ${variant}`,
      category, variant, retail, wholesale: Math.round(retail * 0.76),
      image: `/products/${String(i+1).padStart(2,'0')}.webp` };
  }));
export const productById = new Map(catalog.map(product => [product.id, product]));
export const minimum = role => role === 'dealer' ? 5 : 1;
export const productPrice = (product,role) => role === 'dealer' ? product.wholesale : product.retail;
