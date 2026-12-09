import React from "react";
import ReactDOM from "react-dom/client";
import ExplorerTransfers from "./ExplorerTransfers";
import App from "./App";
import "./styles.css";
import "./explorer.css";
import "./theme.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ExplorerTransfers>
      <App />
    </ExplorerTransfers>
  </React.StrictMode>,
);

import "./panes.css";
