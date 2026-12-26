import { apiBaseUrl, crmFetch } from './env.js';

let scriptLoadPromise = null;

export function loadRazorpayScript() {
  if (typeof window !== 'undefined' && window.Razorpay) {
    return Promise.resolve(true);
  }
  if (scriptLoadPromise) return scriptLoadPromise;

  scriptLoadPromise = new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      scriptLoadPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });
  return scriptLoadPromise;
}

export async function startRazorpayBundleCheckout({
  planTier,
  billingCycle = 'Monthly',
  currency = 'INR',
  tenantId = null,
  onSuccess,
  onError,
  onDismiss,
}) {
  try {
    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      throw new Error('Could not load Razorpay Checkout SDK. Check your internet connection.');
    }

    const orderRes = await crmFetch(`${apiBaseUrl}/payments/razorpay?action=create_order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_order',
        plan_tier: planTier,
        billing_cycle: billingCycle,
        currency,
        ...(tenantId ? { tenant_id: tenantId } : {}),
      }),
    });

    const orderJson = await orderRes.json();
    if (!orderJson.success || !orderJson.data?.order_id) {
      throw new Error(orderJson.error || 'Failed to initiate Razorpay order.');
    }

    const order = orderJson.data;

    const rzp = new window.Razorpay({
      key: order.key_id,
      amount: order.amount,
      currency: order.currency,
      name: order.business_name || 'SAR Workforce ERP',
      description: order.description || `${order.plan_name} (${order.billing_cycle})`,
      order_id: order.order_id,
      prefill: order.prefill || {},
      theme: {
        color: order.theme_color || '#2563EB',
      },
      notes: {
        plan_tier: planTier,
        billing_cycle: billingCycle,
      },
      handler: async (response) => {
        try {
          const verifyRes = await crmFetch(`${apiBaseUrl}/payments/razorpay?action=verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'verify',
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            }),
          });
          const verifyJson = await verifyRes.json();
          if (verifyJson.success) {
            onSuccess?.(verifyJson);
          } else {
            onError?.(new Error(verifyJson.error || 'Payment verification failed.'));
          }
        } catch (err) {
          onError?.(err);
        }
      },
      modal: {
        ondismiss: () => {
          onDismiss?.();
        },
      },
    });

    rzp.on('payment.failed', (resp) => {
      const msg = resp?.error?.description || resp?.error?.reason || 'Razorpay payment failed.';
      onError?.(new Error(msg));
    });

    rzp.open();
  } catch (err) {
    onError?.(err);
  }
}
