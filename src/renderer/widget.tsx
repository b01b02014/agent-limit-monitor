import React from "react";
import ReactDOM from "react-dom/client";
import WidgetApp from "./components/WidgetApp";
import "./widget.css";

ReactDOM.createRoot(document.getElementById("widget-root")!).render(
  <React.StrictMode>
    <WidgetApp />
  </React.StrictMode>
);
