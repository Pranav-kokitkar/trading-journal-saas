import { API_BASE_URL } from "../config/api";

export const loadRazorpayScript = () =>
  new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });

export const createPaymentOrder = async (authorizationToken) => {
  const response = await fetch(`${API_BASE_URL}/payment/create-order`, {
    method: "POST",
    headers: { Authorization: authorizationToken },
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || "Unable to create payment order");
  }
  return data;
};

export const verifyPayment = async (authorizationToken, paymentResponse) => {
  const response = await fetch(`${API_BASE_URL}/payment/verify`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authorizationToken,
    },
    body: JSON.stringify(paymentResponse),
  });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message || "Payment verification failed");
  }
  return data;
};

export const createCheckoutOptions = ({ order, handler, onDismiss }) => ({
  key: order.key,
  amount: order.amount,
  currency: order.currency,
  order_id: order.orderId,
  name: "Kyros Journal PRO",
  description: "Kyros Journal PRO — 30 days",
  handler,
  modal: { ondismiss: onDismiss },
  theme: { color: "#6e7cff" },
});
