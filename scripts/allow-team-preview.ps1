# Run in an Administrator PowerShell window. Allow only this web preview's
# TCP port on the Wi-Fi/hotspot addresses, from their own local subnets.
$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Windows requires an Administrator PowerShell window to add this firewall exception.'
}
function Get-LocalSubnet([string]$address, [int]$prefix) {
    $bytes = [Net.IPAddress]::Parse($address).GetAddressBytes()
    $networkBytes = for ($index = 0; $index -lt 4; $index++) {
        $bits = [Math]::Min(8, [Math]::Max(0, $prefix - 8 * $index))
        $mask = if ($bits -eq 0) { 0 } else { (256 - [Math]::Pow(2, 8 - $bits)) }
        $bytes[$index] -band [int]$mask
    }
    return (($networkBytes -join '.') + '/' + $prefix)
}
$adapters = Get-NetAdapter | Where-Object { $_.Status -eq 'Up' -and ($_.Name -match '^Wi-Fi' -or $_.InterfaceDescription -match 'Wi-Fi Direct Virtual Adapter') }
foreach ($adapter in $adapters) {
    $addresses = Get-NetIPAddress -InterfaceIndex $adapter.ifIndex -AddressFamily IPv4 | Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*' }
    foreach ($address in $addresses) {
        $ruleName = 'MullaJiGym-Preview-TCP3000-' + $address.IPAddress.Replace('.', '-')
        $rule = Get-NetFirewallRule -Name $ruleName -ErrorAction SilentlyContinue
        if (-not $rule) {
            $subnet = Get-LocalSubnet $address.IPAddress $address.PrefixLength
            New-NetFirewallRule -Name $ruleName -DisplayName ('Mulla ji gym preview · ' + $adapter.Name) -Direction Inbound -Action Allow -Enabled True -Protocol TCP -LocalPort 3000 -LocalAddress $address.IPAddress -RemoteAddress $subnet -Profile Any -EdgeTraversalPolicy Block | Out-Null
        }
        Write-Output ('Share on ' + $adapter.Name + ': http://' + $address.IPAddress + ':3000/')
    }
}
Write-Output 'For a laptop connected to this laptop''s mobile hotspot, use the hotspot adapter address (normally http://192.168.137.1:3000/).'
