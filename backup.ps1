New-Item -ItemType Directory -Force -Path "G:\qr-restaurant-os\backups" | Out-Null
$stamp = Get-Date -Format "yyyy-MM-dd_HH-mm"
Copy-Item "G:\qr-restaurant-os\restaurant.db" "G:\qr-restaurant-os\backups\restaurant_$stamp.db"
Write-Host "Backup saved to G:\qr-restaurant-os\backups\restaurant_$stamp.db"