import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./theme.css";
import "./styles/responsiveSystem.module.css";
import App from "./App.jsx";
import { AuthProvider } from "./store/Auth.jsx";
import { TradeProvider } from "./store/TradeContext.jsx";
import { PerformanceProvider } from "./context/PerformanceContext.jsx";
import { UserProvider } from "./context/UserContext.jsx";
import { AccountProvider } from "./context/AccountContext.jsx";
import { Toaster } from "react-hot-toast";
import { toastConfig } from "./utils/toastConfig.js";
import toastStyles from "./components/Toast/Toast.module.css";
import { Toast } from "./components/Toast/Toast.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AuthProvider>
      <UserProvider>
        <AccountProvider>
          <TradeProvider>
            <PerformanceProvider>
              <App />
              <Toaster
                position={toastConfig.position}
                reverseOrder={false}
                gutter={toastConfig.gutter}
                toastOptions={toastConfig.toastOptions}
                containerClassName={toastStyles.toaster}
              >
                {(t) => (
                  <Toast
                    message={t.message}
                    type={t.type}
                    toastId={t.id}
                  />
                )}
              </Toaster>
            </PerformanceProvider>
          </TradeProvider>
        </AccountProvider>
      </UserProvider>
    </AuthProvider>
  </StrictMode>
);
