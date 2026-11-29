import * as Select from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "lucide-react";
import type { ReactNode } from "react";

export type SelectOption<T extends string> = {
  value: T;
  label: string;
  description?: string;
  icon?: ReactNode;
  tone?: string;
};
export function SelectField<T extends string>({
  label,
  value,
  onValueChange,
  options,
  disabled = false,
  autoFocus = false,
}: {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  options: SelectOption<T>[];
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const selected = options.find((option) => option.value === value);
  return (
    <Select.Root
      value={value}
      onValueChange={(next) => {
        // The hidden form bridge can emit an empty reset while dependent options change.
        if (options.some((option) => option.value === next))
          onValueChange(next as T);
      }}
      disabled={disabled}
    >
      <Select.Trigger
        type="button"
        aria-label={label}
        className="field-select"
        autoFocus={autoFocus}
      >
        {selected?.icon && (
          <span
            className={`select-mark ${selected.tone || ""}`}
            aria-hidden="true"
          >
            {selected.icon}
          </span>
        )}
        <Select.Value />
        <Select.Icon className="select-chevron">
          <ChevronDown size={15} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="select-menu"
          position="popper"
          sideOffset={7}
          align="start"
          collisionPadding={12}
          onEscapeKeyDown={(event) => event.stopPropagation()}
        >
          <Select.ScrollUpButton className="select-scroll">
            <ChevronUp size={14} />
          </Select.ScrollUpButton>
          <Select.Viewport className="select-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                textValue={option.label}
                className="select-option"
              >
                {option.icon && (
                  <span
                    className={`select-option-icon ${option.tone || ""}`}
                    aria-hidden="true"
                  >
                    {option.icon}
                  </span>
                )}
                <span className="select-option-copy">
                  <Select.ItemText>{option.label}</Select.ItemText>
                  {option.description && (
                    <span className="select-option-detail">
                      {option.description}
                    </span>
                  )}
                </span>
                <Select.ItemIndicator className="select-check">
                  <Check size={15} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
          <Select.ScrollDownButton className="select-scroll">
            <ChevronDown size={14} />
          </Select.ScrollDownButton>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
