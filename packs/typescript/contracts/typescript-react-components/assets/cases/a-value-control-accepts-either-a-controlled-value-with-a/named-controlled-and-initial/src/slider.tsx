import { useState } from 'react';

interface ControlledSlider {
  readonly initialValue?: never;
  readonly onChange: (value: number) => void;
  readonly value: number;
}

interface InitialSlider {
  readonly initialValue: number;
  readonly onChange?: never;
  readonly value?: never;
}

export type SliderProps = ControlledSlider | InitialSlider;

export function Slider(props: SliderProps) {
  const [kept, setKept] = useState(props.initialValue ?? 0);

  return <input onChange={(event) => (props.onChange ?? setKept)(Number(event.target.value))} type="range" value={props.value ?? kept} />;
}
