import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { FeedbackProvider } from "./components/ui/FeedbackProvider";
import "./index.css";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Failed to find the root element");
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <FeedbackProvider>
      <App />
    </FeedbackProvider>
  </React.StrictMode>
);
