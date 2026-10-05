# Script to push PACEE-backend to dev-divanshu branch

cd "d:\pace venue\PACEE-backend"

# Ensure we are tracking all the newly created files
git add .

# Commit the changes for the new venue dashboard backend module
git commit -m "feat: Add isolated PACEE-Venue dashboard backend module and dedicated DB config"

# Ensure we have the branch and check it out
# If the branch already exists, it will switch to it. If not, it will create it.
git checkout -B dev-divanshu

# Push the branch to the remote repository (assumes 'origin' is the remote name)
git push -u origin dev-divanshu

Write-Host "Code successfully pushed to dev-divanshu branch!" -ForegroundColor Green
