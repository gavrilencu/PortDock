// Translations for the private network between servers (components/overlay.tsx),
// load balancing and the Kubernetes features of applications and databases
// (autoscaling, builds in the cluster, databases on a cluster).
export const ro: Record<string, string> = {
  // Private network
  "Private network between servers": "Rețea privată între servere",
  "An encrypted WireGuard network between your Docker servers. Databases can be reached from applications on other servers, and an application on several servers is balanced through its primary server.":
    "O rețea WireGuard criptată între serverele tale Docker. Bazele de date sunt accesibile aplicațiilor de pe alte servere, iar o aplicație de pe mai multe servere este echilibrată prin serverul ei principal.",
  "Private network": "Rețea privată",
  "Each server that joins runs a small WireGuard container. Kubernetes clusters do not join: their nodes have a network of their own.":
    "Fiecare server din rețea rulează un container WireGuard mic. Clusterele Kubernetes nu intră: nodurile lor au propria rețea.",
  Subnet: "Subrețea",
  "Addresses of the servers on the private network. Choose a range your networks do not use.":
    "Adresele serverelor în rețeaua privată. Alege un interval pe care rețelele tale nu îl folosesc.",
  "UDP port": "Port UDP",
  "Open this UDP port between the servers (firewall, security group).": "Deschide acest port UDP între servere (firewall, security group).",
  "Choose at least two servers.": "Alege cel puțin două servere.",
  Join: "Intră",
  "Private address": "Adresă privată",
  "Reached at": "Accesibil la",
  "How the other servers reach this one. Empty: its host and the UDP port.": "Cum ajung celelalte servere la acesta. Gol: host-ul lui și portul UDP.",
  "{up}/{total} servers connected": "{up}/{total} servere conectate",
  unreachable: "inaccesibil",
  starting: "pornește",
  stopped: "oprit",
  "Private network saved": "Rețeaua privată a fost salvată",
  "The servers connect within a minute.": "Serverele se conectează în cel mult un minut.",
  // Database private access
  "Private access": "Acces privat",
  "For applications on your other servers, through the encrypted private network. Nothing is published on the internet.":
    "Pentru aplicațiile de pe celelalte servere, prin rețeaua privată criptată. Nimic nu este publicat pe internet.",
  "The server of this database is not in the private network. An administrator adds it in Settings → Network & proxy.":
    "Serverul acestei baze de date nu este în rețeaua privată. Un administrator îl adaugă în Setări → Rețea și proxy.",
  "Reachable from the other servers": "Accesibilă de pe celelalte servere",
  "Publishes the database on the private address of its server.": "Publică baza de date pe adresa privată a serverului ei.",
  "Private access saved": "Accesul privat a fost salvat",
  "Private access saved — the container was recreated": "Accesul privat a fost salvat — containerul a fost recreat",
  "From applications in the same namespace of the cluster, use host {host}.": "Din aplicațiile din același namespace al clusterului, folosește host-ul {host}.",
  // Load balancing
  "Balance the traffic through the primary server": "Echilibrează traficul prin serverul principal",
  "One DNS record for the primary server: its proxy spreads the requests over the replicas of every server through the private network, and stops sending them to a server whose health check fails. Applies from the next deployment.":
    "O singură înregistrare DNS, pentru serverul principal: proxy-ul lui împarte cererile între replicile de pe toate serverele prin rețeaua privată și nu mai trimite nimic unui server care pică health check-ul. Se aplică de la următorul deploy.",
  "Not in the private network: {servers}. An administrator adds them in Settings → Network & proxy; until then they get no traffic through the primary server.":
    "Nu sunt în rețeaua privată: {servers}. Un administrator le adaugă în Setări → Rețea și proxy; până atunci nu primesc trafic prin serverul principal.",
  // Autoscaling
  "Autoscaling on CPU": "Autoscalare după CPU",
  "The cluster adds pods while they use more CPU than the target, and removes them five minutes after the load drops. Needs metrics-server (installed with k3s).":
    "Clusterul adaugă pod-uri cât timp folosesc mai mult CPU decât ținta și le elimină la cinci minute după ce scade încărcarea. Necesită metrics-server (instalat cu k3s).",
  "Maximum pods": "Număr maxim de pod-uri",
  "Between the replicas and this number.": "Între numărul de replici și acest număr.",
  "CPU target (%)": "Țintă CPU (%)",
  "Of the CPU limit, or of 0.1 CPU per pod without a limit.": "Din limita de CPU sau din 0,1 CPU per pod fără limită.",
  "The minimum: the autoscaler adds pods above it.": "Minimul: autoscalarea adaugă pod-uri peste el.",
  // Builds in the cluster
  Automatic: "Automat",
  "In the cluster (BuildKit)": "În cluster (BuildKit)",
  "A pod of the cluster builds the image with BuildKit and pushes it to the registry. Nixpacks needs a Docker server.":
    "Un pod al clusterului construiește imaginea cu BuildKit și o urcă în registry. Nixpacks are nevoie de un server Docker.",
  "Automatic: the Docker server PortDock runs on, or the cluster itself (BuildKit) when there is none.":
    "Automat: serverul Docker pe care rulează PortDock sau, dacă nu există, clusterul însuși (BuildKit).",
  "Images are built on a Docker server, or by a pod of the cluster (BuildKit), and pushed to the registry the cluster pulls from. Applications, Docker Compose stacks, previews and databases run on the cluster; one-click services stay on Docker servers.":
    "Imaginile se construiesc pe un server Docker sau într-un pod al clusterului (BuildKit) și se urcă în registry-ul din care trage clusterul. Aplicațiile, stack-urile Docker Compose, preview-urile și bazele de date rulează în cluster; serviciile one-click rămân pe serverele Docker.",
};

export const ru: Record<string, string> = {
  // Private network
  "Private network between servers": "Частная сеть между серверами",
  "An encrypted WireGuard network between your Docker servers. Databases can be reached from applications on other servers, and an application on several servers is balanced through its primary server.":
    "Зашифрованная сеть WireGuard между вашими Docker-серверами. Базы данных доступны приложениям на других серверах, а трафик приложения на нескольких серверах балансируется через его основной сервер.",
  "Private network": "Частная сеть",
  "Each server that joins runs a small WireGuard container. Kubernetes clusters do not join: their nodes have a network of their own.":
    "На каждом сервере сети работает небольшой контейнер WireGuard. Кластеры Kubernetes не подключаются: у их узлов своя сеть.",
  Subnet: "Подсеть",
  "Addresses of the servers on the private network. Choose a range your networks do not use.":
    "Адреса серверов в частной сети. Выберите диапазон, который не используют ваши сети.",
  "UDP port": "UDP-порт",
  "Open this UDP port between the servers (firewall, security group).": "Откройте этот UDP-порт между серверами (файрвол, security group).",
  "Choose at least two servers.": "Выберите не менее двух серверов.",
  Join: "В сети",
  "Private address": "Частный адрес",
  "Reached at": "Доступен по адресу",
  "How the other servers reach this one. Empty: its host and the UDP port.": "Как другие серверы подключаются к этому. Пусто: его хост и UDP-порт.",
  "{up}/{total} servers connected": "подключено серверов: {up}/{total}",
  unreachable: "недоступен",
  starting: "запускается",
  stopped: "остановлен",
  "Private network saved": "Частная сеть сохранена",
  "The servers connect within a minute.": "Серверы подключатся в течение минуты.",
  // Database private access
  "Private access": "Частный доступ",
  "For applications on your other servers, through the encrypted private network. Nothing is published on the internet.":
    "Для приложений на других ваших серверах, через зашифрованную частную сеть. В интернет ничего не публикуется.",
  "The server of this database is not in the private network. An administrator adds it in Settings → Network & proxy.":
    "Сервер этой базы данных не входит в частную сеть. Администратор добавляет его в Настройках → Сеть и прокси.",
  "Reachable from the other servers": "Доступна с других серверов",
  "Publishes the database on the private address of its server.": "Публикует базу данных на частном адресе её сервера.",
  "Private access saved": "Частный доступ сохранён",
  "Private access saved — the container was recreated": "Частный доступ сохранён — контейнер пересоздан",
  "From applications in the same namespace of the cluster, use host {host}.": "Из приложений в том же namespace кластера используйте хост {host}.",
  // Load balancing
  "Balance the traffic through the primary server": "Балансировать трафик через основной сервер",
  "One DNS record for the primary server: its proxy spreads the requests over the replicas of every server through the private network, and stops sending them to a server whose health check fails. Applies from the next deployment.":
    "Одна DNS-запись для основного сервера: его прокси распределяет запросы между репликами всех серверов через частную сеть и перестаёт отправлять их серверу, не прошедшему проверку здоровья. Применяется со следующего развёртывания.",
  "Not in the private network: {servers}. An administrator adds them in Settings → Network & proxy; until then they get no traffic through the primary server.":
    "Не в частной сети: {servers}. Администратор добавляет их в Настройках → Сеть и прокси; до тех пор они не получают трафик через основной сервер.",
  // Autoscaling
  "Autoscaling on CPU": "Автомасштабирование по CPU",
  "The cluster adds pods while they use more CPU than the target, and removes them five minutes after the load drops. Needs metrics-server (installed with k3s).":
    "Кластер добавляет поды, пока они используют больше CPU, чем целевое значение, и убирает их через пять минут после снижения нагрузки. Нужен metrics-server (устанавливается с k3s).",
  "Maximum pods": "Максимум подов",
  "Between the replicas and this number.": "Между числом реплик и этим числом.",
  "CPU target (%)": "Целевая загрузка CPU (%)",
  "Of the CPU limit, or of 0.1 CPU per pod without a limit.": "От лимита CPU или от 0,1 CPU на под без лимита.",
  "The minimum: the autoscaler adds pods above it.": "Минимум: автомасштабирование добавляет поды сверх него.",
  // Builds in the cluster
  Automatic: "Автоматически",
  "In the cluster (BuildKit)": "В кластере (BuildKit)",
  "A pod of the cluster builds the image with BuildKit and pushes it to the registry. Nixpacks needs a Docker server.":
    "Под кластера собирает образ с помощью BuildKit и отправляет его в реестр. Для Nixpacks нужен Docker-сервер.",
  "Automatic: the Docker server PortDock runs on, or the cluster itself (BuildKit) when there is none.":
    "Автоматически: Docker-сервер, на котором работает PortDock, или сам кластер (BuildKit), если его нет.",
  "Images are built on a Docker server, or by a pod of the cluster (BuildKit), and pushed to the registry the cluster pulls from. Applications, Docker Compose stacks, previews and databases run on the cluster; one-click services stay on Docker servers.":
    "Образы собираются на Docker-сервере или в поде кластера (BuildKit) и отправляются в реестр, из которого их забирает кластер. Приложения, стеки Docker Compose, превью и базы данных работают в кластере; сервисы в один клик остаются на Docker-серверах.",
};
