import { Toaster as Sonner, type ToasterProps } from "sonner";

export function Toaster(props: ToasterProps) {
  // Between the tabs and the corner for who plays at the top of the menu, the settings and
  // the pause menu; clicks go through it (App.css).
  return (
    <Sonner
      position="top-right"
      theme="dark"
      richColors
      closeButton
      visibleToasts={4}
      expand
      offset={{ top: 14, right: "max(296px, 21.5vw)" }}
      toastOptions={{
        classNames: {
          toast: "app-toast",
          title: "app-toast-title",
          description: "app-toast-description",
          closeButton: "app-toast-close",
          actionButton: "app-toast-action",
          cancelButton: "app-toast-cancel",
          success: "app-toast-success",
          info: "app-toast-info",
          warning: "app-toast-warning",
          error: "app-toast-error",
        },
      }}
      {...props}
    />
  );
}
