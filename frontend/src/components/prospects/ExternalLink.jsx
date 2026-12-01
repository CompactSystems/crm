import { safeExternalUrl } from "../../utils/prospects";

// A link to an imported web address; plain text when it is not a safe one.
export default function ExternalLink({ value, children }) {

    const href = safeExternalUrl(value);

    if (!href) {
        return value ? <span>{value}</span> : "-";
    }

    return (
        <a href={href} target="_blank" rel="noopener noreferrer">
            {children || value}
        </a>
    );

}
