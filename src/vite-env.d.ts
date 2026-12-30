/// <reference types="vite/client" />

/** scripts/phone/file-list-plugin.mjs */
declare module "virtual:phone-files" {
  const list: import("./game/phone/file-store").FileList;
  export default list;
}
