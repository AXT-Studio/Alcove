import { FileMenu } from "./FileMenu";
import { SettingsPopover } from "./SettingsPopover";

export const Header = () => (
    <div class="alcove-header">
        <FileMenu />
        <SettingsPopover />
    </div>
);
