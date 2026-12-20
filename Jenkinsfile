pipeline {
  agent any

  triggers {
    githubPush()
    pollSCM('H/2 * * * *')
  }

  options { timestamps() }

  environment {
    AWS_DEFAULT_REGION = 'ap-south-1'
    NAME_PREFIX        = 'taha'
    BACKEND_PORT       = '5000'
    SSH_USER           = 'ubuntu'
    DB_NAME            = 'appdb'      // must match dev.tfvars
    DB_USER            = 'dbadmin'    // must match dev.tfvars
  }

  stages {
    stage('Checkout') {
      steps { checkout scm }
    }

    stage('Install & Test') {
      steps {
        sh 'if [ -f package-lock.json ]; then npm ci; else npm install; fi'
        sh 'npm test --if-present'
      }
    }

    stage('Find servers') {
      steps {
        script {
          env.BE_IP = sh(returnStdout: true, script: "aws ec2 describe-instances --filters Name=tag:Name,Values=${NAME_PREFIX}-dev-backend Name=instance-state-name,Values=running --query 'Reservations[0].Instances[0].PublicIpAddress' --output text").trim()
          env.DB_HOST = sh(returnStdout: true, script: "aws rds describe-db-instances --db-instance-identifier ${NAME_PREFIX}-dev-rds --query 'DBInstances[0].Endpoint.Address' --output text").trim()
          echo "Backend=${env.BE_IP}  RDS=${env.DB_HOST}"
        }
      }
    }

    stage('Package') {
      steps {
        sh 'tar czf /tmp/app.tgz --exclude=.git --exclude=node_modules .'
      }
    }

    stage('Deploy') {
      steps {
        sshagent(['app-ssh-key']) {
          withCredentials([string(credentialsId: 'db-password', variable: 'DB_PASSWORD')]) {
            sh '''
              SSH_OPTS="-o StrictHostKeyChecking=no"
              SSH="ssh $SSH_OPTS $SSH_USER@$BE_IP"
              $SSH 'cloud-init status --wait || true'
              scp $SSH_OPTS /tmp/app.tgz deploy/backend.service $SSH_USER@$BE_IP:/tmp/

              # env file with secrets (password passed through stdin, never in the repo)
              printf 'PORT=%s\\nDB_HOST=%s\\nDB_NAME=%s\\nDB_USER=%s\\nDB_PASSWORD=%s\\n' \
                "$BACKEND_PORT" "$DB_HOST" "$DB_NAME" "$DB_USER" "$DB_PASSWORD" \
                | $SSH 'sudo tee /etc/backend.env >/dev/null && sudo chown root:ubuntu /etc/backend.env && sudo chmod 640 /etc/backend.env'

              $SSH 'sudo mkdir -p /opt/backend && sudo chown ubuntu:ubuntu /opt/backend && find /opt/backend -mindepth 1 -delete && tar xzf /tmp/app.tgz -C /opt/backend && cd /opt/backend && (npm ci --omit=dev || npm install --omit=dev)'
            '''
          }
        }
      }
    }

    stage('DB migrations') {
      steps {
        sshagent(['app-ssh-key']) {
          sh '''
            ssh -o StrictHostKeyChecking=no $SSH_USER@$BE_IP 'cd /opt/backend && if grep -q "\\"migrate\\"" package.json; then set -a; . /etc/backend.env; set +a; npm run migrate; else echo "no migrate script, skipping"; fi'
          '''
        }
      }
    }

    stage('Restart service') {
      steps {
        sshagent(['app-ssh-key']) {
          sh '''
            ssh -o StrictHostKeyChecking=no $SSH_USER@$BE_IP 'sudo cp /tmp/backend.service /etc/systemd/system/backend.service && sudo systemctl daemon-reload && sudo systemctl enable backend && sudo systemctl restart backend'
          '''
        }
      }
    }

    stage('Smoke test /health') {
      steps {
        sh '''
          code=$(curl -s -o /dev/null -w '%{http_code}' --retry 10 --retry-delay 3 --retry-connrefused http://$BE_IP:$BACKEND_PORT/health)
          echo "HTTP $code"
          [ "$code" = "200" ]
        '''
      }
    }
  }

  post {
    success { echo "Backend pipeline SUCCESS -> http://${env.BE_IP}:5000/health" }
    failure { echo 'Backend pipeline FAILED' }
  }
}
