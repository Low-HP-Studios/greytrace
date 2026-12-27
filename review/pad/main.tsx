import "@fontsource-variable/archivo/wdth";
import ReactDOM from "react-dom/client";
import { PadTrial } from "./PadTrial";
import "./pad.css";

// No StrictMode: it would start the trial twice, and a real controller with it.
ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(<PadTrial />);
