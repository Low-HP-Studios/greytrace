import { createRoot } from "react-dom/client";
import "../../src/App.css";
import { MenuPieces } from "./MenuPieces";

document.documentElement.dataset.hall = "";
createRoot(document.getElementById("root")!).render(<MenuPieces />);
