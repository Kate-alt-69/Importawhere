-- Importawhere (iw) for Roblox Studio (3.r.d/roblox/Importawhere/Importawhere.lua)
--
-- Self-contained Roblox Studio Luau plugin providing:
-- - Toolbar button (`Importawhere (iw)`) toggling a DockWidget
-- - Live Export Preview inspecting `Selection:Get()` (`BasePart`, `MeshPart`, `Model`, `Motor6D` rigs)
-- - One-click static export to Blockbench `.bbmodel` JSON (printed/stored in a Script or Output for saving)
-- - Static `.bbmodel` / Minecraft `.json` cube importer directly into `Workspace`

local Selection = game:GetService("Selection")
local HttpService = game:GetService("HttpService")
local ChangeHistoryService = game:GetService("ChangeHistoryService")

local toolbar = plugin:CreateToolbar("Importawhere (iw)")
local toggleBtn = toolbar:CreateButton(
	"ImportawhereToggle",
	"Open Importawhere (iw) Static Importer & Export Preview",
	"rbxassetid://4458901886",
	"Importawhere (iw)"
)

local widgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Float,
	false,
	false,
	380,
	460,
	320,
	340
)
local widget = plugin:CreateDockWidgetPluginGui("ImportawhereDockWidget", widgetInfo)
widget.Title = "Importawhere (iw) — Static Import & Export Preview"

-- --- Build Clean DockWidget UI ---
local rootFrame = Instance.new("Frame")
rootFrame.Size = UDim2.new(1, 0, 1, 0)
rootFrame.BackgroundColor3 = Color3.fromRGB(36, 36, 40)
rootFrame.Parent = widget

local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 10)
padding.PaddingBottom = UDim.new(0, 10)
padding.PaddingLeft = UDim.new(0, 10)
padding.PaddingRight = UDim.new(0, 10)
padding.Parent = rootFrame

local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = rootFrame

local statsLabel = Instance.new("TextLabel")
statsLabel.Size = UDim2.new(1, 0, 0, 96)
statsLabel.BackgroundColor3 = Color3.fromRGB(48, 48, 54)
statsLabel.TextColor3 = Color3.fromRGB(235, 235, 240)
statsLabel.TextXAlignment = Enum.TextXAlignment.Left
statsLabel.TextYAlignment = Enum.TextYAlignment.Top
statsLabel.TextWrapped = true
statsLabel.Font = Enum.Font.Code
statsLabel.TextSize = 13
statsLabel.Text = "Select Parts or Models in Explorer to preview export stats."
statsLabel.LayoutOrder = 1
statsLabel.Parent = rootFrame

local exportBtn = Instance.new("TextButton")
exportBtn.Size = UDim2.new(1, 0, 0, 34)
exportBtn.BackgroundColor3 = Color3.fromRGB(52, 120, 214)
exportBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
exportBtn.Font = Enum.Font.SourceSansBold
exportBtn.TextSize = 15
exportBtn.Text = "Export Selection as Blockbench (.bbmodel) JSON"
exportBtn.LayoutOrder = 2
exportBtn.Parent = rootFrame

local importBox = Instance.new("TextBox")
importBox.Size = UDim2.new(1, 0, 0, 150)
importBox.BackgroundColor3 = Color3.fromRGB(26, 26, 30)
importBox.TextColor3 = Color3.fromRGB(220, 220, 225)
importBox.PlaceholderText = "Paste .bbmodel or Minecraft .json content here to import into Workspace..."
importBox.ClearTextOnFocus = false
importBox.MultiLine = true
importBox.TextWrapped = true
importBox.TextXAlignment = Enum.TextXAlignment.Left
importBox.TextYAlignment = Enum.TextYAlignment.Top
importBox.Font = Enum.Font.Code
importBox.TextSize = 12
importBox.Text = ""
importBox.LayoutOrder = 3
importBox.Parent = rootFrame

local importBtn = Instance.new("TextButton")
importBtn.Size = UDim2.new(1, 0, 0, 34)
importBtn.BackgroundColor3 = Color3.fromRGB(46, 154, 96)
importBtn.TextColor3 = Color3.fromRGB(255, 255, 255)
importBtn.Font = Enum.Font.SourceSansBold
importBtn.TextSize = 15
importBtn.Text = "Import .bbmodel / .json into Workspace"
importBtn.LayoutOrder = 4
importBtn.Parent = rootFrame

-- Collects BaseParts and Motor6D rig joints recursively from active selection
local function collectSelection()
	local parts = {}
	local joints = {}
	local seen = {}

	local function visit(inst)
		if seen[inst] then
			return
		end
		seen[inst] = true
		if inst:IsA("BasePart") then
			table.insert(parts, inst)
		elseif inst:IsA("Motor6D") then
			table.insert(joints, inst)
		end
		for _, child in ipairs(inst:GetChildren()) do
			visit(child)
		end
	end

	for _, obj in ipairs(Selection:Get()) do
		visit(obj)
	end
	return parts, joints
end

local function refreshPreview()
	local parts, joints = collectSelection()
	local meshParts = 0
	for _, p in ipairs(parts) do
		if p:IsA("MeshPart") then
			meshParts += 1
		end
	end
	statsLabel.Text = string.format(
		" Export Preview (Selection)\n Parts: %d (MeshParts: %d)\n Motor6D Rig Joints: %d\n Scale: 1 Stud = 4.48 Blockbench units",
		#parts,
		meshParts,
		#joints
	)
end

-- Exports selected BaseParts as Blockbench `.bbmodel` cube JSON inside a ModuleScript for copy/save
exportBtn.MouseButton1Click:Connect(function()
	local parts, _ = collectSelection()
	if #parts == 0 then
		warn("[Importawhere] Select at least one BasePart or Model first.")
		return
	end

	-- 1 Roblox stud ≈ 0.28m; 1m = 16 Blockbench units -> 1 stud ≈ 4.48 units
	local studToBb = 4.48
	local elements = {}
	local outliner = {}

	for idx, part in ipairs(parts) do
		local id = HttpService:GenerateGUID(false)
		local pos = part.Position
		local half = part.Size * 0.5
		table.insert(elements, {
			name = part.Name,
			type = "cube",
			uuid = id,
			from = { (pos.X - half.X) * studToBb, (pos.Y - half.Y) * studToBb, (pos.Z - half.Z) * studToBb },
			to = { (pos.X + half.X) * studToBb, (pos.Y + half.Y) * studToBb, (pos.Z + half.Z) * studToBb },
		})
		table.insert(outliner, id)
	end

	local payload = HttpService:JSONEncode({
		meta = { format_version = "4.10", model_format = "free", box_uv = false },
		name = "RobloxExport",
		resolution = { width = 16, height = 16 },
		elements = elements,
		outliner = outliner,
		textures = {},
	})

	importBox.Text = payload
	print(string.format("[Importawhere] Generated .bbmodel JSON for %d Part(s) in the preview box.", #parts))
end)

-- Imports pasted `.bbmodel` or Minecraft `.json` cubes as anchored Parts inside a new Workspace Model
importBtn.MouseButton1Click:Connect(function()
	local ok, data = pcall(function()
		return HttpService:JSONDecode(importBox.Text)
	end)
	if not ok or type(data) ~= "table" or type(data.elements) ~= "table" then
		warn("[Importawhere] Invalid .bbmodel or Minecraft .json payload.")
		return
	end

	local bbToStud = 1.0 / 4.48
	local model = Instance.new("Model")
	model.Name = tostring(data.name or "ImportawhereModel")

	for idx, elem in ipairs(data.elements) do
		if type(elem.from) == "table" and type(elem.to) == "table" then
			local f = elem.from
			local t = elem.to
			local sx = math.max(math.abs((t[1] or 0) - (f[1] or 0)) * bbToStud, 0.05)
			local sy = math.max(math.abs((t[2] or 0) - (f[2] or 0)) * bbToStud, 0.05)
			local sz = math.max(math.abs((t[3] or 0) - (f[3] or 0)) * bbToStud, 0.05)
			local cx = ((f[1] or 0) + (t[1] or 0)) * 0.5 * bbToStud
			local cy = ((f[2] or 0) + (t[2] or 0)) * 0.5 * bbToStud
			local cz = ((f[3] or 0) + (t[3] or 0)) * 0.5 * bbToStud

			local part = Instance.new("Part")
			part.Name = tostring(elem.name or ("Cube_" .. tostring(idx)))
			part.Anchored = true
			part.Size = Vector3.new(sx, sy, sz)
			part.Position = Vector3.new(cx, cy, cz)
			part.Parent = model
		end
	end

	model.Parent = workspace
	Selection:Set({ model })
	ChangeHistoryService:SetWaypoint("Importawhere Static Import")
	print(string.format("[Importawhere] Imported %d cube(s) into Workspace.%s", #model:GetChildren(), model.Name))
end)

Selection.SelectionChanged:Connect(refreshPreview)
toggleBtn.Click:Connect(function()
	widget.Enabled = not widget.Enabled
	if widget.Enabled then
		refreshPreview()
	end
end)

refreshPreview()
