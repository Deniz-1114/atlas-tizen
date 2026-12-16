// Only map known preferences to CSS. AVPlay and burned-in captions are not
// rendered by the browser and cannot inherit video::cue rules.
const sizes = { small: '1.8vw', medium: '2.4vw', large: '3.1vw', huge: '3.8vw' };
const colors = { white: '#fff', yellow: '#ffed72', cyan: '#85f5ff' };
const backgrounds = { solid: '#000', dim: 'rgba(0,0,0,.6)', clear: 'transparent' };
const delays = { early2: -2, early1: -1, earlyHalf: -0.5, lateHalf: 0.5, late1: 1, late2: 2 };

export function captionStyle(settings) {
  const size = sizes[settings.captionSize];
  const color = colors[settings.captionColor];
  const background = backgrounds[settings.captionBackground];
  return [
    size && `font-size:${size}`,
    color && `color:${color}`,
    background && `background-color:${background}`,
    background === 'transparent' && 'text-shadow:0 1px 4px black,0 -1px 4px black',
  ]
    .filter(Boolean)
    .join(';');
}

export function applyCaptions(settings) {
  const style = document.getElementById('caption-style');
  const css = captionStyle(settings);
  if (style) style.textContent = css ? '#video::cue {' + css + '}' : '';
  return { subtitleDelay: delays[settings.captionDelay] || 0 };
}
