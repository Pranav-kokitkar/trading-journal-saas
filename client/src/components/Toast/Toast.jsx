import toast from "react-hot-toast";
import styles from "./Toast.module.css";

export const Toast = ({ message, type = "default", toastId }) => {
  const getIcon = () => {
    switch (type) {
      case "success":
        return "✓";
      case "error":
        return "✕";
      case "loading":
        return "⟳";
      case "warning":
        return "!";
      case "info":
      default:
        return "i";
    }
  };

  const status = type === "default" || type === "blank" ? "info" : type;

  return (
    <div className={`${styles.toast} ${styles[`toast-${status}`]}`}>
      <div className={styles.toastContent}>
        <span className={`${styles.icon} ${styles[`icon-${status}`]}`}>
          {getIcon()}
        </span>
        <span className={styles.message}>{message}</span>
      </div>
      <button
        className={styles.closeBtn}
        onClick={() => toast.dismiss(toastId)}
        aria-label="Close notification"
      >
        ✕
      </button>
    </div>
  );
};
