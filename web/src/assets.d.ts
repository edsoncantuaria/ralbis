declare module '*.svg' {
  const img: { src: string };
  export default img;
}
declare module '*.svg?raw' {
  const raw: string;
  export default raw;
}
