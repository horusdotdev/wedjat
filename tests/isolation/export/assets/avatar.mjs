export { default as color } from "./color.js";

export function draw(button, color) {
  button.innerHTML = `<svg width="40" height="40" viewBox="0 0 40 40">
    <defs>
      <linearGradient id="tint">
        <stop stop-color="${color}" />
        <stop offset="1" stop-color="teal" />
      </linearGradient>
      <clipPath id="crop"><rect width="40" height="40" /></clipPath>
      <symbol id="icon.eye"><circle cx="18" cy="14" r="3" /></symbol>
    </defs>
    <g clip-path="url(#crop)">
      <circle cx="20" cy="20" r="19" fill="url(#tint)">
        <animate attributeName="r" values="17;19;17" dur="1s" repeatCount="indefinite"/>
      </circle>
      <use href="#icon.eye"/>
    </g>
  </svg>`;
}
