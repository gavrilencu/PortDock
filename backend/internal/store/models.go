package store

import (
	"context"
	"strconv"
	"strings"
)

type User struct {
	ID           int64  `db:"id" json:"id"`
	Email        string `db:"email" json:"email"`
	Name         string `db:"name" json:"name"`
	PasswordHash string `db:"password_hash" json:"-"`
	Role         string `db:"role" json:"role"`
	CreatedAt    string `db:"created_at" json:"created_at"`
	// TOTPSecret is encrypted; it is set (but not yet enabled) during 2FA enrollment.
	TOTPSecret   string `db:"totp_secret" json:"-"`
	TOTPEnabled  bool   `db:"totp_enabled" json:"totp_enabled"`
	TOTPLastStep int64  `db:"totp_last_step" json:"-"`
	// RecoveryCodes holds comma-separated SHA-256 hashes of unused recovery codes.
	RecoveryCodes string `db:"recovery_codes" json:"-"`
	// AuthSource is "" for local accounts or the slug of the SSO provider that created it.
	AuthSource  string `db:"auth_source" json:"auth_source"`
	Disabled    bool   `db:"disabled" json:"disabled"`
	LastLoginAt string `db:"last_login_at" json:"last_login_at"`
	// Locale is the interface language chosen by the user ("" = default, English).
	Locale string `db:"locale" json:"locale"`
	// ServiceAccount marks an account for automation (CI, scripts): it has no
	// password, cannot sign in, and only acts through API tokens that
	// administrators create for it.
	ServiceAccount bool `db:"service_account" json:"service_account"`
}

func (u User) HasPassword() bool { return u.PasswordHash != "" }

// Session is a browser login. ID is a short prefix of the token hash.
type Session struct {
	TokenHash  string `db:"token_hash" json:"-"`
	UserID     int64  `db:"user_id" json:"user_id"`
	ExpiresAt  string `db:"expires_at" json:"expires_at"`
	CreatedAt  string `db:"created_at" json:"created_at"`
	LastSeenAt string `db:"last_seen_at" json:"last_seen_at"`
	IP         string `db:"ip" json:"ip"`
	UserAgent  string `db:"user_agent" json:"user_agent"`
	// Method is how the session was established: password, password+totp, password+recovery or sso:<slug>.
	Method string `db:"method" json:"method"`
	// Token is the API token of the request (Method "token").
	Token *APIToken `db:"-" json:"-"`
}

// SSOProvider is an OpenID Connect identity provider (Entra ID, Okta, Google, Keycloak…).
type SSOProvider struct {
	ID           int64  `db:"id" json:"id"`
	Slug         string `db:"slug" json:"slug"`
	Name         string `db:"name" json:"name"`
	Kind         string `db:"kind" json:"kind"` // preset: entra | google | okta | keycloak | authentik | gitlab | oidc
	Issuer       string `db:"issuer" json:"issuer"`
	ClientID     string `db:"client_id" json:"client_id"`
	ClientSecret string `db:"client_secret" json:"-"` // encrypted
	Scopes       string `db:"scopes" json:"scopes"`
	Enabled      bool   `db:"enabled" json:"enabled"`
	// AutoRegister creates accounts on first login (just-in-time provisioning).
	AutoRegister bool   `db:"auto_register" json:"auto_register"`
	DefaultRole  string `db:"default_role" json:"default_role"`
	// AllowedDomains restricts logins to these email domains (comma-separated; empty = any).
	AllowedDomains string `db:"allowed_domains" json:"allowed_domains"`
	GroupsClaim    string `db:"groups_claim" json:"groups_claim"`
	// AdminGroups grants the admin role to members of these groups (synced on every login).
	AdminGroups string `db:"admin_groups" json:"admin_groups"`
	// TrustEmail links existing accounts by email when the provider does not send email_verified.
	TrustEmail bool   `db:"trust_email" json:"trust_email"`
	CreatedAt  string `db:"created_at" json:"created_at"`
}

// UserIdentity links a user to a subject at an SSO provider.
type UserIdentity struct {
	ID         int64  `db:"id" json:"id"`
	UserID     int64  `db:"user_id" json:"user_id"`
	ProviderID int64  `db:"provider_id" json:"provider_id"`
	Subject    string `db:"subject" json:"subject"`
	Email      string `db:"email" json:"email"`
	CreatedAt  string `db:"created_at" json:"created_at"`
}

func (u User) IsAdmin() bool { return u.Role == "owner" || u.Role == "admin" }

type APIToken struct {
	ID         int64  `db:"id" json:"id"`
	UserID     int64  `db:"user_id" json:"user_id"`
	Name       string `db:"name" json:"name"`
	TokenHash  string `db:"token_hash" json:"-"`
	LastUsedAt string `db:"last_used_at" json:"last_used_at"`
	CreatedAt  string `db:"created_at" json:"created_at"`
	// Scope caps what the token may do, within the rights of its user:
	// read | deploy | write (no deletions, members or approvals) | full.
	Scope string `db:"scope" json:"scope"`
	// ProjectIDs limits the token to these projects (comma separated, "" = all).
	ProjectIDs string `db:"project_ids" json:"project_ids"`
	ExpiresAt  string `db:"expires_at" json:"expires_at"` // "" = never
	CreatedBy  int64  `db:"created_by" json:"created_by"`
}

// Projects returns the projects the token is limited to (nil = all).
func (t APIToken) Projects() []int64 {
	var ids []int64
	for _, s := range SplitList(t.ProjectIDs) {
		if id, err := strconv.ParseInt(s, 10, 64); err == nil {
			ids = append(ids, id)
		}
	}
	return ids
}

// Expired reports whether the token is past its expiry date.
func (t APIToken) Expired() bool { return t.ExpiresAt != "" && t.ExpiresAt <= Now() }

// Limited reports whether the token has less than its user's full rights.
func (t APIToken) Limited() bool { return t.Scope != "full" || t.ProjectIDs != "" }

type SSHKey struct {
	ID         int64  `db:"id" json:"id"`
	Name       string `db:"name" json:"name"`
	PublicKey  string `db:"public_key" json:"public_key"`
	PrivateKey string `db:"private_key" json:"-"`
	CreatedAt  string `db:"created_at" json:"created_at"`
}

type Server struct {
	ID             int64  `db:"id" json:"id"`
	Name           string `db:"name" json:"name"`
	Description    string `db:"description" json:"description"`
	Host           string `db:"host" json:"host"`
	Port           int    `db:"port" json:"port"`
	User           string `db:"user" json:"user"`
	SSHKeyID       int64  `db:"ssh_key_id" json:"ssh_key_id"`
	IsLocal        bool   `db:"is_local" json:"is_local"`
	Status         string `db:"status" json:"status"`
	StatusMessage  string `db:"status_message" json:"status_message"`
	DockerVersion  string `db:"docker_version" json:"docker_version"`
	ProxyEnabled   bool   `db:"proxy_enabled" json:"proxy_enabled"`
	ProxyStatus    string `db:"proxy_status" json:"proxy_status"`
	WildcardDomain string `db:"wildcard_domain" json:"wildcard_domain"`
	LastCheckAt    string `db:"last_check_at" json:"last_check_at"`
	// The private network (overlay package): whether the server joins it,
	// its address and WireGuard keys, and how the others reach it.
	OverlayJoin       bool   `db:"overlay_join" json:"overlay_join"`
	OverlayIP         string `db:"overlay_ip" json:"overlay_ip"`
	OverlayPublicKey  string `db:"overlay_public_key" json:"overlay_public_key"`
	OverlayPrivateKey string `db:"overlay_private_key" json:"-"`
	OverlayEndpoint   string `db:"overlay_endpoint" json:"overlay_endpoint"`
	// Kind is "docker" (a Docker host, local or over SSH) or "kubernetes": one
	// namespace of a cluster, driven with kubectl (package kube). Kubeconfig
	// (encrypted) holds the cluster's address and credentials; it is empty when
	// PortDock runs in a pod of the cluster and uses its service account.
	Kind          string `db:"kind" json:"kind"`
	Kubeconfig    string `db:"kubeconfig" json:"-"`
	KubeNamespace string `db:"kube_namespace" json:"kube_namespace"`
	// KubeIngressClass and KubeStorageClass are empty for the cluster's defaults.
	// KubeClusterIssuer is the cert-manager ClusterIssuer of HTTPS domains, and
	// KubeVolumeSize the size of the volumes created for applications.
	KubeIngressClass  string `db:"kube_ingress_class" json:"kube_ingress_class"`
	KubeClusterIssuer string `db:"kube_cluster_issuer" json:"kube_cluster_issuer"`
	KubeStorageClass  string `db:"kube_storage_class" json:"kube_storage_class"`
	KubeVolumeSize    string `db:"kube_volume_size" json:"kube_volume_size"`
	// KubeRegistryID is the registry of the cluster: applications built from
	// Git that have no registry of their own push their images there, and the
	// cluster pulls them from it (0: each application must choose one).
	KubeRegistryID int64  `db:"kube_registry_id" json:"kube_registry_id"`
	CreatedAt      string `db:"created_at" json:"created_at"`

	HasKubeconfig bool `db:"-" json:"has_kubeconfig"`
}

// KindKubernetes is the Kind of a server that is a Kubernetes cluster.
const KindKubernetes = "kubernetes"

// IsKubernetes reports whether the server is a Kubernetes cluster.
func (s Server) IsKubernetes() bool { return s.Kind == KindKubernetes }

type Project struct {
	ID          int64  `db:"id" json:"id"`
	Name        string `db:"name" json:"name"`
	Description string `db:"description" json:"description"`
	// DefaultRole applies to members without an explicit project role:
	// none (private project) | viewer | developer | maintainer.
	DefaultRole string `db:"default_role" json:"default_role"`
	CreatedAt   string `db:"created_at" json:"created_at"`
}

type Environment struct {
	ID        int64  `db:"id" json:"id"`
	ProjectID int64  `db:"project_id" json:"project_id"`
	Name      string `db:"name" json:"name"`
	// Protected environments can only be changed by maintainers; developer
	// deployments become approval requests.
	Protected bool `db:"protected" json:"protected"`
	// RequireApproval holds every deployment (including git pushes) until a
	// maintainer other than the requester approves it.
	RequireApproval bool   `db:"require_approval" json:"require_approval"`
	CreatedAt       string `db:"created_at" json:"created_at"`
}

// ProjectMember grants a user a role in one project.
type ProjectMember struct {
	ProjectID int64  `db:"project_id" json:"project_id"`
	UserID    int64  `db:"user_id" json:"user_id"`
	Role      string `db:"role" json:"role"` // viewer | developer | maintainer
	CreatedAt string `db:"created_at" json:"created_at"`
}

type Application struct {
	ID            int64  `db:"id" json:"id"`
	UUID          string `db:"uuid" json:"uuid"`
	EnvironmentID int64  `db:"environment_id" json:"environment_id"`
	ServerID      int64  `db:"server_id" json:"server_id"`
	Name          string `db:"name" json:"name"`
	Description   string `db:"description" json:"description"`
	SourceType    string `db:"source_type" json:"source_type"`
	GitRepository string `db:"git_repository" json:"git_repository"`
	GitBranch     string `db:"git_branch" json:"git_branch"`
	GitCommit     string `db:"git_commit" json:"git_commit"`
	GitToken      string `db:"git_token" json:"-"`
	// GitSSHKey (encrypted) is the application's deploy key for SSH repositories;
	// GitSSHPublicKey is what to add to the repository's deploy keys.
	GitSSHKey          string `db:"git_ssh_key" json:"-"`
	GitSSHPublicKey    string `db:"git_ssh_public_key" json:"git_ssh_public_key"`
	GitHubAppID        int64  `db:"github_app_id" json:"github_app_id"`
	GitHubInstallation int64  `db:"github_installation_id" json:"github_installation_id"`
	GitFullName        string `db:"git_full_name" json:"git_full_name"`
	// Azure DevOps source: the connection (token), project and repository ids, and
	// the service hook that notifies PortDock of pushes.
	AzureConnectionID int64  `db:"azure_connection_id" json:"azure_connection_id"`
	AzureProjectID    string `db:"azure_project_id" json:"azure_project_id"`
	AzureRepoID       string `db:"azure_repo_id" json:"azure_repo_id"`
	AzureHookID       string `db:"azure_hook_id" json:"azure_hook_id"`
	AzureHookError    string `db:"azure_hook_error" json:"azure_hook_error"`
	// Vulnerability scanning (Trivy): on every deploy, blocking at a severity
	// ("", "critical", "high"), optionally ignoring vulnerabilities without a fix.
	ScanOnDeploy      bool   `db:"scan_on_deploy" json:"scan_on_deploy"`
	ScanBlock         string `db:"scan_block" json:"scan_block"`
	ScanIgnoreUnfixed bool   `db:"scan_ignore_unfixed" json:"scan_ignore_unfixed"`
	// ProxyMode: "" follows the corporate proxy setting for containers, "on" or "off" overrides it.
	ProxyMode string `db:"proxy_mode" json:"proxy_mode"`
	// Static analysis of the source (Semgrep) after the checkout, which can block
	// the deployment; dynamic scan (OWASP ZAP baseline) of the running application.
	SastOnDeploy bool   `db:"sast_on_deploy" json:"sast_on_deploy"`
	SastBlock    string `db:"sast_block" json:"sast_block"`
	DastOnDeploy bool   `db:"dast_on_deploy" json:"dast_on_deploy"`
	DastTarget   string `db:"dast_target" json:"dast_target"` // URL to scan; empty: the application itself
	// ComposeHostAccess lets the compose file use privileged mode, host paths,
	// devices and capabilities. Only administrators can grant it.
	ComposeHostAccess  bool   `db:"compose_host_access" json:"compose_host_access"`
	BuildPack          string `db:"build_pack" json:"build_pack"`
	BaseDirectory      string `db:"base_directory" json:"base_directory"`
	DockerfilePath     string `db:"dockerfile_path" json:"dockerfile_path"`
	ComposePath        string `db:"compose_path" json:"compose_path"`
	ComposeService     string `db:"compose_service" json:"compose_service"`
	DockerImage        string `db:"docker_image" json:"docker_image"`
	InstallCommand     string `db:"install_command" json:"install_command"`
	BuildCommand       string `db:"build_command" json:"build_command"`
	StartCommand       string `db:"start_command" json:"start_command"`
	PublishDirectory   string `db:"publish_directory" json:"publish_directory"`
	Port               int    `db:"port" json:"port"`
	PortsMapping       string `db:"ports_mapping" json:"ports_mapping"`
	Domains            string `db:"domains" json:"domains"`
	HTTPS              bool   `db:"https" json:"https"`
	HealthCheckPath    string `db:"health_check_path" json:"health_check_path"`
	HealthCheckTimeout int    `db:"health_check_timeout" json:"health_check_timeout"`
	PreDeployCommand   string `db:"pre_deploy_command" json:"pre_deploy_command"`
	PostDeployCommand  string `db:"post_deploy_command" json:"post_deploy_command"`
	WatchPaths         string `db:"watch_paths" json:"watch_paths"`
	AutoDeploy         bool   `db:"auto_deploy" json:"auto_deploy"`
	PreviewEnabled     bool   `db:"preview_enabled" json:"preview_enabled"`
	PreviewDomain      string `db:"preview_domain" json:"preview_domain"`
	WebhookSecret      string `db:"webhook_secret" json:"-"` // encrypted; shown only to writers
	CPULimit           string `db:"cpu_limit" json:"cpu_limit"`
	MemoryLimit        string `db:"memory_limit" json:"memory_limit"`
	Replicas           int    `db:"replicas" json:"replicas"`
	// LoadBalance sends the traffic of every server's replicas through the
	// primary server's proxy, over the private network.
	LoadBalance bool `db:"load_balance" json:"load_balance"`
	// AutoscaleMax lets a Kubernetes cluster add pods, up to this number, while
	// their average CPU use is above AutoscaleCPU percent (0: Replicas pods).
	AutoscaleMax int `db:"autoscale_max" json:"autoscale_max"`
	AutoscaleCPU int `db:"autoscale_cpu" json:"autoscale_cpu"`
	// Canary deployments: CanaryPercent of the traffic goes to the new version
	// for CanaryMinutes; it is rolled back when more than CanaryMaxErrors percent
	// of its responses are server errors (0: deploy everything at once).
	CanaryPercent       int     `db:"canary_percent" json:"canary_percent"`
	CanaryMinutes       int     `db:"canary_minutes" json:"canary_minutes"`
	CanaryMaxErrors     float64 `db:"canary_max_errors" json:"canary_max_errors"`
	CustomLabels        string  `db:"custom_labels" json:"custom_labels"`
	CustomDockerOptions string  `db:"custom_docker_options" json:"custom_docker_options"`
	Status              string  `db:"status" json:"status"`
	CurrentImage        string  `db:"current_image" json:"current_image"`
	// RegistryID pushes built images to (and pulls private images from) this registry.
	RegistryID int64 `db:"registry_id" json:"registry_id"`
	// RegistryImage overrides the repository path (default: <namespace>/<app name>).
	RegistryImage string `db:"registry_image" json:"registry_image"`
	// BuildServerID builds on a dedicated server (0 = the primary server).
	BuildServerID int64  `db:"build_server_id" json:"build_server_id"`
	CreatedAt     string `db:"created_at" json:"created_at"`
	UpdatedAt     string `db:"updated_at" json:"updated_at"`

	HasGitToken bool `db:"-" json:"has_git_token"`
}

func (a Application) DomainList() []string { return SplitList(a.Domains) }

// Registry is a container registry used to push built images and pull private ones.
type Registry struct {
	ID        int64  `db:"id" json:"id"`
	Name      string `db:"name" json:"name"`
	Kind      string `db:"kind" json:"kind"` // dockerhub | ghcr | gitlab | harbor | quay | ecr | generic
	Host      string `db:"host" json:"host"`
	Username  string `db:"username" json:"username"` // ECR: access key ID
	Password  string `db:"password" json:"-"`        // encrypted token/password; ECR: secret access key
	Namespace string `db:"namespace" json:"namespace"`
	CreatedAt string `db:"created_at" json:"created_at"`
}

type EnvVar struct {
	ID        int64  `db:"id" json:"id"`
	OwnerType string `db:"owner_type" json:"owner_type"`
	OwnerID   int64  `db:"owner_id" json:"owner_id"`
	// Service scopes the variable to one Docker Compose service ("" = the whole application).
	Service   string `db:"service" json:"service"`
	Key       string `db:"key" json:"key"`
	Value     string `db:"value" json:"value"`
	IsBuild   bool   `db:"is_build" json:"is_build"`
	IsPreview bool   `db:"is_preview" json:"is_preview"`
	IsSecret  bool   `db:"is_secret" json:"is_secret"`
	CreatedAt string `db:"created_at" json:"created_at"`
	// RefStoreID points the variable at a secret of an external secret store
	// (RefPath, RefKey), read when a deployment starts; Value stays empty.
	RefStoreID int64  `db:"ref_store_id" json:"ref_store_id"`
	RefPath    string `db:"ref_path" json:"ref_path"`
	RefKey     string `db:"ref_key" json:"ref_key"`
}

// DeploymentCols lists the columns of a deployment except its log, which can
// be megabytes: every list and status check reads these only.
const DeploymentCols = "id, uuid, application_id, status, trigger, commit_sha, commit_message, branch, pr_number, image, rollback_of, force_rebuild, started_at, finished_at, created_at, requested_by, reviewed_by, reviewed_at, review_comment, version_id, canary_status, canary_info"

// DeploymentByID loads a deployment without its log.
func DeploymentByID(ctx context.Context, db *DB, id int64) (Deployment, error) {
	return Get[Deployment](ctx, db, "SELECT "+DeploymentCols+" FROM deployments WHERE id = ?", id)
}

type Deployment struct {
	ID            int64  `db:"id" json:"id"`
	UUID          string `db:"uuid" json:"uuid"`
	ApplicationID int64  `db:"application_id" json:"application_id"`
	Status        string `db:"status" json:"status"`
	Trigger       string `db:"trigger" json:"trigger"`
	CommitSHA     string `db:"commit_sha" json:"commit_sha"`
	CommitMessage string `db:"commit_message" json:"commit_message"`
	Branch        string `db:"branch" json:"branch"`
	PRNumber      int    `db:"pr_number" json:"pr_number"`
	Image         string `db:"image" json:"image"`
	RollbackOf    int64  `db:"rollback_of" json:"rollback_of"`
	ForceRebuild  bool   `db:"force_rebuild" json:"force_rebuild"`
	Logs          string `db:"logs" json:"logs,omitempty"`
	StartedAt     string `db:"started_at" json:"started_at"`
	FinishedAt    string `db:"finished_at" json:"finished_at"`
	CreatedAt     string `db:"created_at" json:"created_at"`
	// Approval workflow (status pending_approval → queued | rejected).
	RequestedBy   int64  `db:"requested_by" json:"requested_by"`
	ReviewedBy    int64  `db:"reviewed_by" json:"reviewed_by"`
	ReviewedAt    string `db:"reviewed_at" json:"reviewed_at"`
	ReviewComment string `db:"review_comment" json:"review_comment"`
	// VersionID is the version a production deployment created or deployed.
	VersionID int64 `db:"version_id" json:"version_id"`
	// Canary: "" | observing | promoted | rolled_back, and its live numbers (JSON).
	CanaryStatus string `db:"canary_status" json:"canary_status"`
	CanaryInfo   string `db:"canary_info" json:"canary_info"`
}

// AppVersion is a deployable version of an application (see app_versions).
type AppVersion struct {
	ID            int64  `db:"id" json:"id"`
	ApplicationID int64  `db:"application_id" json:"application_id"`
	Number        int    `db:"number" json:"number"`
	DeploymentID  int64  `db:"deployment_id" json:"deployment_id"`
	CommitSHA     string `db:"commit_sha" json:"commit_sha"`
	CommitMessage string `db:"commit_message" json:"commit_message"`
	Branch        string `db:"branch" json:"branch"`
	Image         string `db:"image" json:"image"`
	Services      string `db:"services" json:"-"`
	ComposeFile   string `db:"compose_file" json:"-"`
	Status        string `db:"status" json:"status"`
	CreatedAt     string `db:"created_at" json:"created_at"`
}

type Database struct {
	ID            int64  `db:"id" json:"id"`
	UUID          string `db:"uuid" json:"uuid"`
	EnvironmentID int64  `db:"environment_id" json:"environment_id"`
	ServerID      int64  `db:"server_id" json:"server_id"`
	Name          string `db:"name" json:"name"`
	Description   string `db:"description" json:"description"`
	Engine        string `db:"engine" json:"engine"`
	Image         string `db:"image" json:"image"`
	Username      string `db:"username" json:"username"`
	Password      string `db:"password" json:"-"`
	DatabaseName  string `db:"database_name" json:"database_name"`
	PublicPort    int    `db:"public_port" json:"public_port"`
	PublicHost    string `db:"public_host" json:"public_host"`
	// OverlayPort publishes the database on its server's private address,
	// for the applications and replicas of the other servers.
	OverlayPort int    `db:"overlay_port" json:"overlay_port"` // domain external clients connect to; "" = server host/IP
	CPULimit    string `db:"cpu_limit" json:"cpu_limit"`
	MemoryLimit string `db:"memory_limit" json:"memory_limit"`
	CustomArgs  string `db:"custom_args" json:"custom_args"`
	Status      string `db:"status" json:"status"`
	CreatedAt   string `db:"created_at" json:"created_at"`
	// Point-in-time recovery (PostgreSQL): continuous WAL archiving and base
	// backups on a schedule, keeping the last PITRRetention base backups.
	PITR          bool   `db:"pitr" json:"pitr"`
	PITRSchedule  string `db:"pitr_schedule" json:"pitr_schedule"`
	PITRRetention int    `db:"pitr_retention" json:"pitr_retention"`
	PITRS3        bool   `db:"pitr_s3" json:"pitr_s3"`
	// Last state of the WAL archiver, read every minute.
	PITRArchivedAt   string `db:"pitr_archived_at" json:"pitr_archived_at"`
	PITRArchiveError string `db:"pitr_archive_error" json:"pitr_archive_error"`
	PITRSyncedAt     string `db:"pitr_synced_at" json:"pitr_synced_at"`
	// DataVolume is the Docker volume of the data ("" = sy-<uuid>); a
	// failover moves the database onto the volume of its promoted replica.
	DataVolume string `db:"data_volume" json:"-"`
	// ReplicationPassword (encrypted) is the password of the portdock_replica role.
	ReplicationPassword string `db:"replication_password" json:"-"`
	// FailoverAuto promotes a replica on another server when the primary's
	// server has been unreachable for FailoverAfter seconds.
	FailoverAuto  bool `db:"failover_auto" json:"failover_auto"`
	FailoverAfter int  `db:"failover_after" json:"failover_after"`
}

// VolumeName is the Docker volume holding the database's data.
func (d Database) VolumeName() string {
	if d.DataVolume != "" {
		return d.DataVolume
	}
	return "sy-" + d.UUID
}

// DBReplica is a streaming replica (hot standby, read-only) of a PostgreSQL database.
type DBReplica struct {
	ID         int64  `db:"id" json:"id"`
	DatabaseID int64  `db:"database_id" json:"database_id"`
	UUID       string `db:"uuid" json:"uuid"`
	ServerID   int64  `db:"server_id" json:"server_id"`
	PublicPort int    `db:"public_port" json:"public_port"`
	// Status: creating | streaming | lagging | disconnected | failed | promoting.
	Status  string `db:"status" json:"status"`
	Message string `db:"message" json:"message"`
	// Lag measured on the primary (bytes of WAL not replayed yet, seconds).
	LagBytes   int64   `db:"lag_bytes" json:"lag_bytes"`
	LagSeconds float64 `db:"lag_seconds" json:"lag_seconds"`
	CheckedAt  string  `db:"checked_at" json:"checked_at"`
	CreatedAt  string  `db:"created_at" json:"created_at"`
}

// Slot is the replication slot the replica streams from.
func (r DBReplica) Slot() string { return "portdock_" + r.UUID }

// PITRBackup is a base backup (pg_basebackup) of a database with point-in-time recovery.
type PITRBackup struct {
	ID         int64  `db:"id" json:"id"`
	DatabaseID int64  `db:"database_id" json:"database_id"`
	Status     string `db:"status" json:"status"` // running | success | failed
	File       string `db:"file" json:"file"`
	Size       int64  `db:"size" json:"size"`
	// StartWAL is the first WAL segment the backup needs.
	StartWAL   string `db:"start_wal" json:"start_wal"`
	Message    string `db:"message" json:"message"`
	StartedAt  string `db:"started_at" json:"started_at"`
	FinishedAt string `db:"finished_at" json:"finished_at"`
}

// PITRRestore is a restore of a database to a point in time.
type PITRRestore struct {
	ID         int64  `db:"id" json:"id"`
	DatabaseID int64  `db:"database_id" json:"database_id"`
	TargetTime string `db:"target_time" json:"target_time"`
	Status     string `db:"status" json:"status"` // pending | running | success | failed
	Message    string `db:"message" json:"message"`
	BaseFile   string `db:"base_file" json:"base_file"`
	// ReplacedDir keeps the data the restore replaced (inside the data volume).
	ReplacedDir string `db:"replaced_dir" json:"replaced_dir"`
	// Timeline is the PostgreSQL timeline the restore started.
	Timeline   int    `db:"timeline" json:"timeline"`
	CreatedBy  int64  `db:"created_by" json:"created_by"`
	StartedAt  string `db:"started_at" json:"started_at"`
	FinishedAt string `db:"finished_at" json:"finished_at"`
}

type Service struct {
	ID            int64  `db:"id" json:"id"`
	UUID          string `db:"uuid" json:"uuid"`
	EnvironmentID int64  `db:"environment_id" json:"environment_id"`
	ServerID      int64  `db:"server_id" json:"server_id"`
	Name          string `db:"name" json:"name"`
	Description   string `db:"description" json:"description"`
	Template      string `db:"template" json:"template"`
	Compose       string `db:"compose" json:"compose"`
	Domain        string `db:"domain" json:"domain"`
	Status        string `db:"status" json:"status"`
	// HostAccess lets the compose file use privileged mode, host paths,
	// devices and capabilities. Only administrators can grant it.
	HostAccess bool   `db:"host_access" json:"host_access"`
	CreatedAt  string `db:"created_at" json:"created_at"`
}

type Backup struct {
	ID         int64  `db:"id" json:"id"`
	DatabaseID int64  `db:"database_id" json:"database_id"`
	Schedule   string `db:"schedule" json:"schedule"`
	Retention  int    `db:"retention" json:"retention"`
	UploadS3   bool   `db:"upload_s3" json:"upload_s3"`
	Enabled    bool   `db:"enabled" json:"enabled"`
	LastRunAt  string `db:"last_run_at" json:"last_run_at"`
	CreatedAt  string `db:"created_at" json:"created_at"`
	// VerifySchedule test-restores the latest backup of the schedule into a
	// temporary container (cron, "" = never).
	VerifySchedule string `db:"verify_schedule" json:"verify_schedule"`
}

type BackupRun struct {
	ID       int64  `db:"id" json:"id"`
	BackupID int64  `db:"backup_id" json:"backup_id"`
	Kind     string `db:"kind" json:"kind"`     // scheduled | manual | pre-restore
	Status   string `db:"status" json:"status"` // pending | running | success | failed
	// File is the backup's path on the database's server.
	File       string `db:"file" json:"file"`
	Size       int64  `db:"size" json:"size"`
	Message    string `db:"message" json:"message"`
	CreatedAt  string `db:"created_at" json:"created_at"`
	StartedAt  string `db:"started_at" json:"started_at"`
	FinishedAt string `db:"finished_at" json:"finished_at"`
	// Restoring this backup: "" | pending | running | success | failed.
	RestoreStatus  string `db:"restore_status" json:"restore_status"`
	RestoreMessage string `db:"restore_message" json:"restore_message"`
	RestoredAt     string `db:"restored_at" json:"restored_at"`
	// Test restore into a temporary container: "" | pending | running | success | failed.
	VerifyStatus  string `db:"verify_status" json:"verify_status"`
	VerifyMessage string `db:"verify_message" json:"verify_message"`
	VerifiedAt    string `db:"verified_at" json:"verified_at"`
}

type NotificationChannel struct {
	ID        int64  `db:"id" json:"id"`
	Name      string `db:"name" json:"name"`
	Type      string `db:"type" json:"type"`
	Config    string `db:"config" json:"-"`
	Events    string `db:"events" json:"events"`
	Enabled   bool   `db:"enabled" json:"enabled"`
	CreatedAt string `db:"created_at" json:"created_at"`
}

type Activity struct {
	ID        int64  `db:"id" json:"id"`
	UserID    int64  `db:"user_id" json:"user_id"`
	Action    string `db:"action" json:"action"`
	Target    string `db:"target" json:"target"`
	IP        string `db:"ip" json:"ip"`
	CreatedAt string `db:"created_at" json:"created_at"`
}

// SplitList splits a comma/newline separated list, trimming blanks.
func SplitList(s string) []string {
	var out []string
	for _, p := range strings.FieldsFunc(s, func(r rune) bool { return r == ',' || r == '\n' || r == ';' }) {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// ImageScan is a security scan of an application: its image (Trivy), its
// source (SAST, Semgrep) or the running application (DAST, OWASP ZAP).
type ImageScan struct {
	ID            int64  `db:"id" json:"id"`
	ApplicationID int64  `db:"application_id" json:"application_id"`
	DeploymentID  int64  `db:"deployment_id" json:"deployment_id"`
	Kind          string `db:"kind" json:"kind"`             // image | sast | dast
	Target        string `db:"target" json:"target"`         // the scanned URL (DAST)
	CommitSHA     string `db:"commit_sha" json:"commit_sha"` // the scanned commit (SAST)
	Reports       string `db:"reports" json:"-"`             // comma separated report files
	Service       string `db:"service" json:"service"`
	Image         string `db:"image" json:"image"`
	Trigger       string `db:"trigger" json:"trigger"`
	Status        string `db:"status" json:"status"`
	Critical      int    `db:"critical" json:"critical"`
	High          int    `db:"high" json:"high"`
	Medium        int    `db:"medium" json:"medium"`
	Low           int    `db:"low" json:"low"`
	Unknown       int    `db:"unknown" json:"unknown"`
	Fixable       int    `db:"fixable" json:"fixable"`
	Findings      string `db:"findings" json:"-"`
	Error         string `db:"error" json:"error"`
	CreatedAt     string `db:"created_at" json:"created_at"`
	FinishedAt    string `db:"finished_at" json:"finished_at"`
}

// Monitor is an uptime check of a URL.
type Monitor struct {
	ID                  int64  `db:"id" json:"id"`
	Name                string `db:"name" json:"name"`
	URL                 string `db:"url" json:"url"`
	ApplicationID       int64  `db:"application_id" json:"application_id"`
	IntervalSeconds     int    `db:"interval_seconds" json:"interval_seconds"`
	TimeoutSeconds      int    `db:"timeout_seconds" json:"timeout_seconds"`
	ExpectedStatus      string `db:"expected_status" json:"expected_status"`
	Keyword             string `db:"keyword" json:"keyword"`
	SSLWarnDays         int    `db:"ssl_warn_days" json:"ssl_warn_days"`
	FailuresToAlert     int    `db:"failures_to_alert" json:"failures_to_alert"`
	Enabled             bool   `db:"enabled" json:"enabled"`
	Public              bool   `db:"public" json:"public"`
	Status              string `db:"status" json:"status"`
	ConsecutiveFailures int    `db:"consecutive_failures" json:"consecutive_failures"`
	LastCheckedAt       string `db:"last_checked_at" json:"last_checked_at"`
	LastChangeAt        string `db:"last_change_at" json:"last_change_at"`
	LastResponseMs      int    `db:"last_response_ms" json:"last_response_ms"`
	LastStatusCode      int    `db:"last_status_code" json:"last_status_code"`
	LastError           string `db:"last_error" json:"last_error"`
	SSLExpiresAt        string `db:"ssl_expires_at" json:"ssl_expires_at"`
	SSLWarnedAt         string `db:"ssl_warned_at" json:"-"`
	CreatedAt           string `db:"created_at" json:"created_at"`
}

// MonitorCheck is one check of a monitor.
type MonitorCheck struct {
	ID         int64  `db:"id" json:"id"`
	MonitorID  int64  `db:"monitor_id" json:"monitor_id"`
	OK         bool   `db:"ok" json:"ok"`
	StatusCode int    `db:"status_code" json:"status_code"`
	ResponseMs int    `db:"response_ms" json:"response_ms"`
	Error      string `db:"error" json:"error"`
	CreatedAt  string `db:"created_at" json:"created_at"`
}

// MonitorIncident is an outage of a monitor.
type MonitorIncident struct {
	ID         int64  `db:"id" json:"id"`
	MonitorID  int64  `db:"monitor_id" json:"monitor_id"`
	Error      string `db:"error" json:"error"`
	StartedAt  string `db:"started_at" json:"started_at"`
	ResolvedAt string `db:"resolved_at" json:"resolved_at"`
}

// AzureConnection is an Azure DevOps organization (or collection) reached with a personal access token.
type AzureConnection struct {
	ID        int64  `db:"id" json:"id"`
	Name      string `db:"name" json:"name"`
	URL       string `db:"url" json:"url"`
	Token     string `db:"token" json:"-"` // encrypted
	CreatedAt string `db:"created_at" json:"created_at"`
}

type GitHubApp struct {
	ID            int64  `db:"id" json:"id"`
	Name          string `db:"name" json:"name"`
	AppID         int64  `db:"app_id" json:"app_id"`
	Slug          string `db:"slug" json:"slug"`
	Owner         string `db:"owner" json:"owner"`
	ClientID      string `db:"client_id" json:"client_id"`
	ClientSecret  string `db:"client_secret" json:"-"`
	WebhookSecret string `db:"webhook_secret" json:"-"`
	PrivateKey    string `db:"private_key" json:"-"`
	HTMLURL       string `db:"html_url" json:"html_url"`
	APIURL        string `db:"api_url" json:"api_url"`
	CreatedAt     string `db:"created_at" json:"created_at"`
}

type GitHubInstallation struct {
	ID                  int64  `db:"id" json:"id"`
	GitHubAppID         int64  `db:"github_app_id" json:"github_app_id"`
	InstallationID      int64  `db:"installation_id" json:"installation_id"`
	AccountLogin        string `db:"account_login" json:"account_login"`
	AccountType         string `db:"account_type" json:"account_type"`
	AccountAvatar       string `db:"account_avatar" json:"account_avatar"`
	RepositorySelection string `db:"repository_selection" json:"repository_selection"`
	CreatedAt           string `db:"created_at" json:"created_at"`
}

// CustomCertificate is an uploaded certificate (corporate CA, EV, …) served by
// Traefik for every hostname it covers.
type CustomCertificate struct {
	ID        int64  `db:"id" json:"id"`
	Name      string `db:"name" json:"name"`
	CertPEM   string `db:"cert_pem" json:"-"`
	KeyPEM    string `db:"key_pem" json:"-"`       // encrypted
	Domains   string `db:"domains" json:"domains"` // SANs, comma-separated
	Issuer    string `db:"issuer" json:"issuer"`
	NotBefore string `db:"not_before" json:"not_before"`
	NotAfter  string `db:"not_after" json:"not_after"`
	CreatedAt string `db:"created_at" json:"created_at"`
}

// LDAPDirectory is an LDAP / Active Directory server users can sign in with.
type LDAPDirectory struct {
	ID           int64  `db:"id" json:"id"`
	Name         string `db:"name" json:"name"`
	Slug         string `db:"slug" json:"slug"`
	Kind         string `db:"kind" json:"kind"` // ad | openldap | freeipa | generic
	Host         string `db:"host" json:"host"`
	Port         int    `db:"port" json:"port"`
	Security     string `db:"security" json:"security"` // ldaps | starttls | none
	SkipVerify   bool   `db:"skip_verify" json:"skip_verify"`
	CACert       string `db:"ca_cert" json:"ca_cert"`
	BindDN       string `db:"bind_dn" json:"bind_dn"`
	BindPassword string `db:"bind_password" json:"-"` // encrypted
	BaseDN       string `db:"base_dn" json:"base_dn"`
	// UserFilter finds the account; {username} is replaced (escaped) with what the user typed.
	UserFilter string `db:"user_filter" json:"user_filter"`
	EmailAttr  string `db:"email_attr" json:"email_attr"`
	NameAttr   string `db:"name_attr" json:"name_attr"`
	GroupsAttr string `db:"groups_attr" json:"groups_attr"`
	// RequiredGroups (DNs or CNs, comma-separated): only members may sign in.
	RequiredGroups string `db:"required_groups" json:"required_groups"`
	// AdminGroups: members become admins (synced on every sign-in).
	AdminGroups  string `db:"admin_groups" json:"admin_groups"`
	NestedGroups bool   `db:"nested_groups" json:"nested_groups"` // AD: resolve nested membership
	AutoRegister bool   `db:"auto_register" json:"auto_register"`
	DefaultRole  string `db:"default_role" json:"default_role"`
	Enabled      bool   `db:"enabled" json:"enabled"`
	CreatedAt    string `db:"created_at" json:"created_at"`
}

// AlertRule fires when metric exceeds threshold for duration minutes.
type AlertRule struct {
	ID        int64   `db:"id" json:"id"`
	Name      string  `db:"name" json:"name"`
	Scope     string  `db:"scope" json:"scope"`
	TargetID  int64   `db:"target_id" json:"target_id"`
	Metric    string  `db:"metric" json:"metric"`
	Threshold float64 `db:"threshold" json:"threshold"`
	Duration  int     `db:"duration" json:"duration"`
	Severity  string  `db:"severity" json:"severity"`
	Enabled   bool    `db:"enabled" json:"enabled"`
	CreatedAt string  `db:"created_at" json:"created_at"`
}

// AlertEvent is one firing (and later resolved) occurrence of a rule for a target.
type AlertEvent struct {
	ID             int64   `db:"id" json:"id"`
	RuleID         int64   `db:"rule_id" json:"rule_id"`
	Scope          string  `db:"scope" json:"scope"`
	RefID          int64   `db:"ref_id" json:"ref_id"`
	ServerID       int64   `db:"server_id" json:"server_id"`
	TargetName     string  `db:"target_name" json:"target_name"`
	Status         string  `db:"status" json:"status"`
	Value          float64 `db:"value" json:"value"`
	Message        string  `db:"message" json:"message"`
	StartedAt      string  `db:"started_at" json:"started_at"`
	ResolvedAt     string  `db:"resolved_at" json:"resolved_at"`
	AcknowledgedBy int64   `db:"acknowledged_by" json:"acknowledged_by"`
}

// ChatConversation is a user's conversation with the AI assistant.
type ChatConversation struct {
	ID        int64  `db:"id" json:"id"`
	UserID    int64  `db:"user_id" json:"-"`
	Title     string `db:"title" json:"title"`
	CreatedAt string `db:"created_at" json:"created_at"`
	UpdatedAt string `db:"updated_at" json:"updated_at"`
}

// ChatMessage is one message of a ChatConversation.
type ChatMessage struct {
	ID             int64  `db:"id" json:"id"`
	ConversationID int64  `db:"conversation_id" json:"conversation_id"`
	Role           string `db:"role" json:"role"`
	Content        string `db:"content" json:"content"`
	Model          string `db:"model" json:"model"`
	Error          bool   `db:"error" json:"error,omitempty"`
	// Meta is JSON kept by the API: the tools the assistant used for this
	// reply and the actions it proposed, with their outcome.
	Meta      string `db:"meta" json:"-"`
	CreatedAt string `db:"created_at" json:"created_at"`
}
