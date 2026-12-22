import "@fontsource-variable/archivo/wdth";
import ReactDOM from "react-dom/client";
import { LabApp } from "./LabApp";
import "./lab.css";

// No StrictMode: it would load and set up every character twice.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<LabApp />);
