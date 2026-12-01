import { useState } from 'react';

type SliderProps =
  | { readonly initialValue?: never; readonly onChange: (value: number) => void; readonly value: number }
  | { readonly initialValue: number; readonly onChange?: never; readonly value?: never };

export function Slider(props: SliderProps) {
  const [inner, setInner] = useState(props.initialValue ?? 0);
  const shown = props.value ?? inner;

  return <input onChange={(event) => (props.onChange ?? setInner)(Number(event.target.value))} type="range" value={shown} />;
}
