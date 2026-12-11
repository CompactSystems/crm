import { useState } from "react";
import Modal from "react-bootstrap/Modal";

// The complete message for one row, exactly as WhatsApp will receive it,
// editable before opening the chat.
export default function MessageModal({ row, onSave, onRevert, onClose }) {

    const [text, setText] = useState(row.message);
    const changed = text !== row.message;

    return (
        <Modal show onHide={onClose} size="lg" aria-labelledby="wa-message-title">
            <Modal.Header closeButton>
                <Modal.Title as="h5" id="wa-message-title">
                    Row {row.rowNumber}: {row.name || "No name"} {row.phone ? `(+${row.phone})` : ""}
                </Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {row.errors.length > 0 && (
                    <div className="alert alert-warning py-2">{row.errors.join(". ")}</div>
                )}
                <label className="form-label" htmlFor="wa-message-text">Message for this row</label>
                <textarea
                    id="wa-message-text" className="form-control" rows={8}
                    value={text} onChange={(e) => setText(e.target.value)}
                />
                <div className="form-text">
                    This is the finished message for this customer, with their details already filled in. Changes apply
                    to this row only, for the selected message type. To change every row, edit the Template instead.
                </div>
            </Modal.Body>
            <Modal.Footer>
                {row.edited && (
                    <button type="button" className="btn btn-outline-danger me-auto" onClick={onRevert}>
                        Revert to template
                    </button>
                )}
                <button type="button" className="btn btn-outline-secondary" onClick={onClose}>Close</button>
                <button type="button" className="btn btn-primary" disabled={!changed} onClick={() => onSave(text)}>
                    Save message
                </button>
            </Modal.Footer>
        </Modal>
    );
}
