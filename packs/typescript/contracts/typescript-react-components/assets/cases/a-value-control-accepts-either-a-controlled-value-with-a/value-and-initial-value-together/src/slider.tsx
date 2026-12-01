import { useState } from 'react';

type SliderProps = {
  readonly initialValue?: number;
  readonly onChange?: (value: number) => void;
  readonly value?: number;
};

export function Slider({ initialValue = 0, onChange, value }: SliderProps) {
  const [inner, setInner] = useState(initialValue);

  return <input onChange={(event) => (onChange ?? setInner)(Number(event.target.value))} type="range" value={value ?? inner} />;
}
