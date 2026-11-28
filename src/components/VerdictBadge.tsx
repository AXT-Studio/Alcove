export function VerdictBadge(props: { tone: string | null; visible: string; spoken: string }) {
    return (
        <span class={props.tone ? `alcove-verdict is-${props.tone}` : "alcove-verdict"}>
            {props.visible}
            <span class="alcove-sr">, {props.spoken}</span>
        </span>
    );
}
