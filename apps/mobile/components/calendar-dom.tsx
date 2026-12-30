"use dom";
import { useState } from "react";
import { Editor } from "../../../components/calendar/editor";
import { Visitor } from "../../../components/calendar/visitor";
import { CalendarStyle } from "../../../components/calendar/common";
import type { Call } from "../../../utils/calendar/model";
export default function CalendarDom({
  seller,
  call,
  browse,
  origin,
}: {
  seller: string;
  call: Call;
  browse: (
    seller: string,
    action: string,
    data?: Record<string, unknown>
  ) => Promise<any>;
  origin: string;
  dom?: import("expo/dom").DOMProps;
}) {
  const [guest, view] = useState(false),
    [target, select] = useState(seller);
  return (
    <div style={{ fontFamily: "Poppins, sans-serif", color: "#142519" }}>
      <CalendarStyle />
      <div className="ss-cal">
        <button onClick={() => view(!guest)}>
          {guest ? "Manage my calendar" : "View as visitor"}
        </button>
        {guest && (
          <label>
            Seller public key
            <input
              value={target}
              onChange={(e) => select(e.target.value.trim())}
            />
          </label>
        )}
      </div>
      {guest ? (
        /^[a-f0-9]{64}$/.test(target) && (
          <Visitor
            key={target}
            origin={origin}
            seller={target}
            canSign
            call={(action, data) => browse(target, action, data)}
          />
        )
      ) : (
        <Editor seller={seller} call={call} />
      )}
    </div>
  );
}
