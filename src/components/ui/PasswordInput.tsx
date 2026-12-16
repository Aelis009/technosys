import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { TextInput, type TextInputProps } from "./FormField";

export function PasswordInput({
	id,
	className = "",
	disabled,
	...props
}: Omit<TextInputProps, "type">) {
	const [visible, setVisible] = useState(false);

	return (
		<div className="relative">
			<TextInput
				{...props}
				id={id}
				type={visible ? "text" : "password"}
				disabled={disabled}
				className={`pr-12 [&::-ms-reveal]:hidden ${className}`}
			/>
			<button
				type="button"
				aria-label={visible ? "Hide password" : "Show password"}
				aria-controls={id}
				disabled={disabled}
				onClick={() => setVisible((current) => !current)}
				className="absolute inset-y-0 right-0 grid w-11 cursor-pointer place-items-center rounded-r-xl text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-brand-600 disabled:cursor-not-allowed disabled:text-slate-400"
			>
				{visible ? (
					<EyeOff aria-hidden="true" className="size-5" />
				) : (
					<Eye aria-hidden="true" className="size-5" />
				)}
			</button>
		</div>
	);
}
