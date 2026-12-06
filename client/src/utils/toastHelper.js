/**
 * Toast utility for consistent durations and status-specific notifications.
 * Usage: toastHelper.success(message), toastHelper.error(message), etc.
 */
import { createElement } from "react";
import toast from "react-hot-toast";
import { Toast } from "../components/Toast/Toast";

export const toastHelper = {
  success: (message, duration = 3000) => toast.success(message, { duration }),
  error: (message, duration = 4000) => toast.error(message, { duration }),
  loading: (message) => toast.loading(message),
  info: (message, duration = 4000) => toast(message, { duration }),
  warning: (message, duration = 4000) =>
    toast.custom(
      (t) =>
        createElement(Toast, { message, type: "warning", toastId: t.id }),
      { duration },
    ),
};
