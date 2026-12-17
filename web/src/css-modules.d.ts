// Vite's client types declare *.module.css as Record<string, string>; this narrows it so a missing class reads as undefined.
declare module "*.module.css" {
  const classes: { readonly [name: string]: string };
  export default classes;
}
