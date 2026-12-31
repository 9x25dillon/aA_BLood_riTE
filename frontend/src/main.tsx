import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { installErrorTelemetry } from "./lib/errorTelemetry";
import { applyLargeText } from "./lib/rite";
import "./tokens.css";
import "./theme.css";
import "./observatory.css";

// Before render: boot-time failures should reach telemetry too.
installErrorTelemetry();
applyLargeText();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
