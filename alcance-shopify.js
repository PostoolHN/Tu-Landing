const shopifyLimits = Object.freeze({ products: 10, collections: 3, attachments: 50, bytes: 20 * 1024 * 1024 });

function shopifyScopeReasons(scope, catalog) {
  const reasons = [];
  if (Number(scope.products) > shopifyLimits.products || catalog?.products > shopifyLimits.products) reasons.push('Más de 10 productos');
  if (Number(scope.collections) > shopifyLimits.collections || catalog?.collections > shopifyLimits.collections) reasons.push('Más de 3 colecciones');
  if (scope.type && scope.type !== 'fisicos') reasons.push('Entrega de productos digitales');
  if (scope.market === 'internacional') reasons.push('Ventas internacionales');
  if (['internacional', 'nacionalInternacional', 'digital', 'otro'].includes(scope.shipping)) reasons.push('Método de envío fuera del alcance inicial');
  if (scope.payments?.includes('otro')) reasons.push('Medio de pago por revisar');
  if (scope.integration === 'integracion' && scope.integrationTiming === 'indispensable') reasons.push('La integración debe funcionar antes de la transferencia');
  return reasons;
}

function shopifyQuoteIssues(scope, catalog) {
  const reasons = shopifyScopeReasons(scope, catalog);
  if (!catalog) return [...reasons, 'Falta un catálogo válido'];
  if (Number(scope.products) !== catalog.products || Number(scope.collections) !== catalog.collections) {
    reasons.push('Las cantidades solicitadas deben coincidir con el Excel');
  }
  if (scope.type !== 'fisicos' || scope.market !== 'mexico' ||
      !['nacional', 'recoger', 'ambos', 'pendiente'].includes(scope.shipping) ||
      !Array.isArray(scope.payments) || !scope.payments.length ||
      scope.payments.some(method => !['tarjeta', 'transferencia', 'paypal', 'pendiente'].includes(method)) ||
      (scope.payments.includes('pendiente') && scope.payments.length !== 1) ||
      !['ninguna', 'integracion'].includes(scope.integration)) reasons.push('Revisa los datos de operación de la tienda');
  if (scope.integration === 'integracion' && (scope.integrationTiming !== 'despues' ||
      !String(scope.integrationName || '').trim() || !String(scope.integrationDetails || '').trim())) {
    reasons.push('Indica la app, su función y el momento en que debe quedar activa');
  }
  if (catalog.pendingContent && scope.acceptPending !== true) reasons.push('Confirma si podemos comenzar con contenido pendiente');
  return [...new Set(reasons)];
}

if (typeof module !== 'undefined') module.exports = { shopifyLimits, shopifyScopeReasons, shopifyQuoteIssues };
