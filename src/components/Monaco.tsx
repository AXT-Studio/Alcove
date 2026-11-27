export function Monaco() {
    return (
        <iframe
            src={browser.runtime.getURL("/monaco.html")}
            allow="local-network-access; loopback-network"
            style={{
                display: "block",
                width: "100%",
                height: "100%",
                border: "none",
            }}
        />
    );
}
